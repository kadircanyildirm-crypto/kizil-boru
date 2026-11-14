"""Terrain horizon of a point near the lunar south pole, from LOLA elevation maps.

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

Method: from the site we walk outwards along 720 compass directions (every half
degree). At each step we read the ground height from the elevation map, work out
how high that piece of ground appears above the observer's horizontal plane on
the curved Moon, and keep the highest value per direction. That curve is the
horizon. The half degree spacing follows the method NASA Goddard describes for
its lunar south pole products.

Maps: south polar stereographic, heights in metres above the 1737.4 km sphere.
    x = rho * sin(lon),  y = rho * cos(lon),  rho = 2 R tan((90 deg + lat) / 2)
"""
import numpy as np

R_M = 1737400.0


class PolarDem:
    """An elevation map in south polar stereographic projection."""

    def __init__(self, z, x0, y0, dx, dy, name="memory"):
        """z[row, col] in metres. Pixel (row, col) has its centre at
        x = x0 + (col + 0.5) * dx,  y = y0 + (row + 0.5) * dy  (dy is negative)."""
        self.z = z
        self.x0, self.y0, self.dx, self.dy = float(x0), float(y0), float(dx), float(dy)
        self.name = name
        self.pixel_m = abs(float(dx))

    @classmethod
    def from_file(cls, path):
        import os

        import rasterio

        with rasterio.open(path) as ds:
            z = ds.read(1).astype(np.float32)
            if ds.nodata is not None:
                z[z == ds.nodata] = np.nan
            scale = ds.scales[0] if ds.scales else 1.0
            offset = ds.offsets[0] if ds.offsets else 0.0
            if scale != 1.0 or offset != 0.0:
                z = z * scale + offset
            t = ds.transform
            if abs(t.b) > 1e-9 or abs(t.d) > 1e-9:
                raise ValueError("rotated maps are not supported")
            return cls(z, t.c, t.f, t.a, t.e, name=os.path.basename(path))

    @staticmethod
    def project(lat, lon):
        """Latitude and longitude in radians to map x, y in metres."""
        rho = 2.0 * R_M * np.tan((np.pi / 2 + lat) / 2.0)
        return rho * np.sin(lon), rho * np.cos(lon)

    def sample_xy(self, x, y):
        """Bilinear height at map coordinates. NaN outside the map."""
        col = (x - self.x0) / self.dx - 0.5
        row = (y - self.y0) / self.dy - 0.5
        c0 = np.floor(col).astype(np.int64)
        r0 = np.floor(row).astype(np.int64)
        ok = (c0 >= 0) & (r0 >= 0) & (c0 < self.z.shape[1] - 1) & (r0 < self.z.shape[0] - 1)
        c0c = np.clip(c0, 0, self.z.shape[1] - 2)
        r0c = np.clip(r0, 0, self.z.shape[0] - 2)
        fc = col - c0
        fr = row - r0
        z = self.z
        v = (
            z[r0c, c0c] * (1 - fr) * (1 - fc)
            + z[r0c, c0c + 1] * (1 - fr) * fc
            + z[r0c + 1, c0c] * fr * (1 - fc)
            + z[r0c + 1, c0c + 1] * fr * fc
        )
        return np.where(ok, v, np.nan)

    def sample(self, lat, lon):
        """Bilinear height at latitude and longitude in radians. NaN outside the map."""
        x, y = self.project(lat, lon)
        return self.sample_xy(x, y)


def destination(lat, lon, az, theta):
    """Point reached from (lat, lon) after travelling the central angle theta in the
    compass direction az. All angles in radians; az and theta broadcast together."""
    sin_lat2 = np.sin(lat) * np.cos(theta) + np.cos(lat) * np.sin(theta) * np.cos(az)
    lat2 = np.arcsin(np.clip(sin_lat2, -1.0, 1.0))
    lon2 = lon + np.arctan2(np.sin(az) * np.sin(theta) * np.cos(lat), np.cos(theta) - np.sin(lat) * sin_lat2)
    return lat2, lon2


def horizon(dems, lat_deg, lon_deg, mast_m=2.0, n_az=720, near_km=150.0, far_km=350.0, far_step_m=240.0,
            distances_m=None):
    """Horizon of a site.

    dems: list of PolarDem, finest first. Each sample uses the first map that has
          data at that place.
    Returns a dict with the ground height, the horizon elevation per direction in
    degrees and the distance (km) of the ground that forms the horizon.
    """
    lat, lon = np.radians(lat_deg), np.radians(lon_deg)

    def height(la, lo):
        h = np.full(np.broadcast(la, lo).shape, np.nan, dtype=np.float64)
        for d in dems:
            miss = np.isnan(h)
            if not miss.any():
                break
            h = np.where(miss, d.sample(la, lo), h)
        return h

    ground = float(height(np.array(lat), np.array(lon)))
    if np.isnan(ground):
        raise ValueError("site is outside the elevation maps")
    r0 = R_M + ground + mast_m
    az = np.arange(n_az) * (2 * np.pi / n_az)
    step = dems[0].pixel_m
    if distances_m is not None:
        # The caller decides exactly where along each direction the ground is read.
        s = np.asarray(distances_m, dtype=np.float64)
    else:
        s = np.concatenate([
            np.arange(step / 2, near_km * 1000.0, step),
            np.arange(near_km * 1000.0, far_km * 1000.0, far_step_m),
        ])
    best = np.full(n_az, -np.inf)
    best_s = np.zeros(n_az)
    missing = 0
    # Work in blocks of distance to keep memory small.
    for i in range(0, len(s), 500):
        sb = s[i:i + 500]
        th = sb / R_M
        la2, lo2 = destination(lat, lon, az[:, None], th[None, :])
        h = height(la2, lo2)
        missing += int(np.isnan(h).sum())
        r1 = R_M + h
        el = np.arctan2(r1 * np.cos(th)[None, :] - r0, r1 * np.sin(th)[None, :])
        el = np.where(np.isnan(el), -np.inf, el)
        j = el.argmax(axis=1)
        m = el[np.arange(n_az), j]
        better = m > best
        best = np.where(better, m, best)
        best_s = np.where(better, sb[j], best_s)
    return {
        "ground_m": ground,
        "mast_m": mast_m,
        "az_step_deg": 360.0 / n_az,
        "horizon_deg": np.degrees(best),
        "horizon_dist_km": best_s / 1000.0,
        "samples_without_data": missing,
        "samples_total": int(n_az * len(s)),
    }
