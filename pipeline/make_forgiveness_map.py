"""The forgiveness map: how forgiving is each spot near the south pole if the
landing date slips?

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

NASA's site selection work favours regions with reduced sensitivity to timing
uncertainties (NASA NTRS 20250011660). This script measures that, spot by spot:
for every point of a 250 m grid it works out the terrain horizon, follows the
Sun and the Earth over a year of landing dates, and counts on how many landing
days a lander would survive.

Definitions (the same as on the page):
  - Sun up: any part of the solar disc above the terrain, eclipses by the Earth
    included. Earth in view: centre of the Earth at or above the local horizon.
  - Observer 2 m above the ground.
  - Landing days: every day at 00:00 UTC from 1 December 2026 to 30 November 2027.
  - Mission lengths 6, 14 and 30 days, counted from touchdown.
  - Survival limits from NASA documents: 50 hours without sunlight while the
    Earth is hidden (VIPER), 85 and 150 hours of darkness (Lunar Surface Data Book).
  - Time step 30 minutes.

Terrain: NASA LOLA south pole maps (PGDA product 90): 20 m within 5 km of the
point, 80 m to 150 km, 240 m beyond, as in the page.

Output, per region: data/forgiveness/<region>.bin (uint8 layers) and .json.
Run:  python -I pipeline/make_forgiveness_map.py <80 m map> <240 m map> [region ...]
"""
import datetime
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import numpy as np  # noqa: E402
from numba import njit, prange  # noqa: E402

from terrain import PolarDem  # noqa: E402

ROOT = os.path.normpath(os.path.join(HERE, ".."))
OUT = os.path.join(ROOT, "data", "forgiveness")
R = 1737400.0
R_SUN_KM = 695700.0
R_EARTH_KM = 6378.137
MAST = 2.0
STEP_S = 1800
FIRST_LANDING = datetime.datetime(2026, 12, 1)
N_DAYS = 365
MISSIONS_D = (6, 14, 30)
LIMITS = (("neither", 50), ("dark", 85), ("dark", 150))
N_AZ = 360

REGIONS = {
    # centre in polar stereographic metres, half size, spacing
    "pole": {"cx": 0.0, "cy": 0.0, "half": 40000.0, "step": 250.0,
             "name": "Around the south pole"},
    "mons-mouton": {"lat": -84.7906, "lon": 29.1957, "half": 20000.0, "step": 250.0,
                    "name": "Mons Mouton, where IM-2 Athena landed and Griffin Mission 1 is going"},
}


# ---------------------------------------------------------------- terrain

@njit(cache=True)
def sample(z, x0, y0, px, x, y):
    col = (x - x0) / px - 0.5
    row = (y0 - y) / px - 0.5
    c0 = int(np.floor(col))
    r0 = int(np.floor(row))
    if c0 < 0 or r0 < 0 or c0 >= z.shape[1] - 1 or r0 >= z.shape[0] - 1:
        return np.nan
    fc = col - c0
    fr = row - r0
    return (z[r0, c0] * (1 - fr) * (1 - fc) + z[r0, c0 + 1] * (1 - fr) * fc
            + z[r0 + 1, c0] * fr * (1 - fc) + z[r0 + 1, c0 + 1] * fr * fc)


@njit(cache=True)
def horizon_deg(lat, lon, mast, n_az, cosT, sinT, level, z0, p0, z1, p1, z2, p2, out):
    """Terrain horizon (degrees) of one point; returns the ground height."""
    rho = 2 * R * np.tan((np.pi / 2 + lat) / 2)
    x = rho * np.sin(lon)
    y = rho * np.cos(lon)
    g = sample(z0, p0[0], p0[1], p0[2], x, y)
    if np.isnan(g):
        g = sample(z1, p1[0], p1[1], p1[2], x, y)
    if np.isnan(g):
        return np.nan
    r0 = R + g + mast
    sinLat = np.sin(lat)
    cosLat = np.cos(lat)
    for k in range(n_az):
        az = 2 * np.pi * k / n_az
        ca = np.cos(az)
        sa = np.sin(az)
        best = -1e9
        for j in range(cosT.shape[0]):
            sl2 = sinLat * cosT[j] + cosLat * sinT[j] * ca
            if sl2 > 1.0:
                sl2 = 1.0
            elif sl2 < -1.0:
                sl2 = -1.0
            lat2 = np.arcsin(sl2)
            lon2 = lon + np.arctan2(sa * sinT[j] * cosLat, cosT[j] - sinLat * sl2)
            rr = 2 * R * np.tan((np.pi / 2 + lat2) / 2)
            xx = rr * np.sin(lon2)
            yy = rr * np.cos(lon2)
            h = np.nan
            if level[j] == 0:
                h = sample(z0, p0[0], p0[1], p0[2], xx, yy)
            if np.isnan(h) and level[j] <= 1:
                h = sample(z1, p1[0], p1[1], p1[2], xx, yy)
            if np.isnan(h):
                h = sample(z2, p2[0], p2[1], p2[2], xx, yy)
            if np.isnan(h):
                continue
            r1 = R + h
            el = np.arctan2(r1 * cosT[j] - r0, r1 * sinT[j])
            if el > best:
                best = el
        out[k] = np.degrees(best)
    return g


# ---------------------------------------------------------------- sky

@njit(cache=True)
def hz_at(hz, az):
    n = hz.shape[0]
    a = az % 360.0
    if a < 0:
        a += 360.0
    s = a / (360.0 / n)
    i = int(np.floor(s)) % n
    f = s - np.floor(s)
    j = (i + 1) % n
    return hz[i] * (1 - f) + hz[j] * f


@njit(cache=True)
def disc_fraction(az, el, radius, hz, hmin, hmax):
    if el - radius >= hmax:
        return 1.0
    if el + radius <= hmin:
        return 0.0
    cosEl = max(0.05, np.cos(np.radians(el)))
    seen = 0.0
    total = 0.0
    strips = 9
    for i in range(strips):
        x = (-1.0 + (2.0 * i + 1.0) / strips) * radius
        c = np.sqrt(radius * radius - x * x)
        h = hz_at(hz, az + x / cosEl)
        vis = min(2 * c, max(0.0, el + c - h))
        seen += vis
        total += 2 * c
    return seen / total


@njit(cache=True)
def covered(r, Rb, d):
    if d >= r + Rb:
        return 0.0
    if d <= Rb - r:
        return 1.0
    a = r * r * np.arccos((d * d + r * r - Rb * Rb) / (2 * d * r))
    b = Rb * Rb * np.arccos((d * d + Rb * Rb - r * r) / (2 * d * Rb))
    c = 0.5 * np.sqrt((-d + r + Rb) * (d + r - Rb) * (d - r + Rb) * (d + r + Rb))
    v = (a + b - c) / (np.pi * r * r)
    return min(1.0, max(0.0, v))


@njit(cache=True)
def longest_in_windows(flag, starts, length, out):
    """For each window [s, s+length) the longest run of flag == 1, in steps."""
    T = flag.shape[0]
    # runs of 1s
    rs = np.empty(T // 2 + 2, dtype=np.int64)
    re = np.empty(T // 2 + 2, dtype=np.int64)
    n = 0
    t = 0
    while t < T:
        if flag[t] == 1:
            a = t
            while t < T and flag[t] == 1:
                t += 1
            rs[n] = a
            re[n] = t
            n += 1
        else:
            t += 1
    i = 0
    for d in range(starts.shape[0]):
        a = starts[d]
        b = a + length
        while i < n and re[i] <= a:
            i += 1
        best = 0
        j = i
        while j < n and rs[j] < b:
            lo = max(rs[j], a)
            hi = min(re[j], b)
            if hi - lo > best:
                best = hi - lo
            j += 1
        out[d] = best


@njit(parallel=True, cache=True)
def run_grid(lats, lons, cosT, sinT, level, z0, p0, z1, p1, z2, p2, sun, earth, starts, lengths, limits_steps,
             limit_kind, out_pct, out_median, out_ground):
    npts = lats.shape[0]
    T = sun.shape[0]
    for p in prange(npts):
        hz = np.empty(N_AZ)
        g = horizon_deg(lats[p], lons[p], MAST, N_AZ, cosT, sinT, level, z0, p0, z1, p1, z2, p2, hz)
        out_ground[p] = g
        if np.isnan(g):
            for q in range(out_pct.shape[1]):
                out_pct[p, q] = 255
            for q in range(out_median.shape[1]):
                out_median[p, q] = 255
            continue
        hmin = hz.min()
        hmax = hz.max()
        la = lats[p]
        lo = lons[p]
        up0 = np.cos(la) * np.cos(lo)
        up1 = np.cos(la) * np.sin(lo)
        up2 = np.sin(la)
        e0 = -np.sin(lo)
        e1 = np.cos(lo)
        n0 = -np.sin(la) * np.cos(lo)
        n1 = -np.sin(la) * np.sin(lo)
        n2 = np.cos(la)
        rk = (R + g + MAST) / 1000.0
        s0 = rk * up0
        s1 = rk * up1
        s2 = rk * up2
        dark = np.empty(T, dtype=np.uint8)
        neither = np.empty(T, dtype=np.uint8)
        for t in range(T):
            dx = sun[t, 0] - s0
            dy = sun[t, 1] - s1
            dz = sun[t, 2] - s2
            ds = np.sqrt(dx * dx + dy * dy + dz * dz)
            el = np.degrees(np.arcsin((dx * up0 + dy * up1 + dz * up2) / ds))
            az = np.degrees(np.arctan2(dx * e0 + dy * e1, dx * n0 + dy * n1 + dz * n2))
            rad = np.degrees(np.arcsin(R_SUN_KM / ds))
            fx = earth[t, 0] - s0
            fy = earth[t, 1] - s1
            fz = earth[t, 2] - s2
            de = np.sqrt(fx * fx + fy * fy + fz * fz)
            ele = np.degrees(np.arcsin((fx * up0 + fy * up1 + fz * up2) / de))
            aze = np.degrees(np.arctan2(fx * e0 + fy * e1, fx * n0 + fy * n1 + fz * n2))
            frac = disc_fraction(az, el, rad, hz, hmin, hmax)
            if frac > 0:
                cx = dy * fz - dz * fy
                cy = dz * fx - dx * fz
                cz = dx * fy - dy * fx
                sep = np.degrees(np.arctan2(np.sqrt(cx * cx + cy * cy + cz * cz), dx * fx + dy * fy + dz * fz))
                rade = np.degrees(np.arcsin(R_EARTH_KM / de))
                frac *= 1.0 - covered(rad, rade, sep)
            sun_up = frac > 0
            earth_up = (ele - hz_at(hz, aze)) >= 0
            dark[t] = 0 if sun_up else 1
            neither[t] = 1 if (not sun_up and not earth_up) else 0
        nd = starts.shape[0]
        ld = np.empty(nd, dtype=np.int64)
        ln = np.empty(nd, dtype=np.int64)
        q = 0
        for li in range(lengths.shape[0]):
            longest_in_windows(dark, starts, lengths[li], ld)
            longest_in_windows(neither, starts, lengths[li], ln)
            for k in range(limits_steps.shape[0]):
                cnt = 0
                for d in range(nd):
                    v = ln[d] if limit_kind[k] == 0 else ld[d]
                    if v <= limits_steps[k]:
                        cnt += 1
                out_pct[p, q] = np.uint8(round(100.0 * cnt / nd))
                q += 1
            srt = np.sort(ld)
            med_h = srt[nd // 2] * (STEP_S / 3600.0)
            out_median[p, li] = np.uint8(min(254, round(med_h / 4.0)))


# ---------------------------------------------------------------- inputs

def sun_earth_tables():
    """Sun and Earth positions from the Moon centre, Moon-fixed frame, km."""
    sys.path.insert(0, os.path.join(ROOT, "validation"))
    import spiceypy as sp

    import spice_ref
    spice_ref.load_kernels()
    T = (N_DAYS + max(MISSIONS_D) + 1) * 86400 // STEP_S
    et0 = sp.str2et(FIRST_LANDING.strftime("%Y-%m-%dT%H:%M:%S"))
    sun = np.empty((T, 3))
    earth = np.empty((T, 3))
    for t in range(T):
        et = et0 + t * STEP_S
        sun[t] = sp.spkpos("SUN", et, "MOON_ME", "LT+S", "MOON")[0]
        earth[t] = sp.spkpos("EARTH", et, "MOON_ME", "LT+S", "MOON")[0]
    return sun, earth


def distances():
    d = np.concatenate([
        np.arange(10.0, 5000.0, 20.0),
        np.arange(5000.0, 30000.0, 120.0),
        np.arange(30000.0, 150000.0, 240.0),
        np.arange(150000.0, 350000.0, 960.0),
    ])
    level = np.where(d < 5000.0, 0, np.where(d < 150000.0, 1, 2)).astype(np.int64)
    return d, level


def window20_for(region, cx, cy):
    """20 m ground for the region: the cached 100 km polar square, or a window
    read over the network for regions further out."""
    if region == "pole":
        path = os.path.join(ROOT, "raw", "lola_80s_20m_inner", "inner_100km.npy")
        with open(path + ".json", encoding="utf-8") as f:
            m = json.load(f)
        return np.load(path), (m["x0"], m["y0"], m["pixel_m"])
    cache = os.path.join(ROOT, "raw", "lola_80s_20m_%s.npy" % region)
    if os.path.exists(cache):
        with open(cache + ".json", encoding="utf-8") as f:
            m = json.load(f)
        return np.load(cache), (m["x0"], m["y0"], m["pixel_m"])
    import rasterio
    from rasterio.windows import Window
    half = REGIONS[region]["half"] + 6000.0
    env = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".TIF",
               GDAL_HTTP_MAX_RETRY="8", GDAL_HTTP_RETRY_DELAY="3")
    with rasterio.Env(**env):
        with rasterio.open("/vsicurl/https://pgda.gsfc.nasa.gov/data/LOLA_20mpp/LDEM_80S_20MPP_ADJ.TIF") as ds:
            t = ds.transform
            col0 = int(np.floor((cx - half - t.c) / t.a))
            row0 = int(np.floor((t.f - (cy + half)) / -t.e))
            n = int(round(2 * half / t.a))
            z = ds.read(1, window=Window(col0, row0, n, n)).astype(np.float32)
            meta = {"x0": t.c + col0 * t.a, "y0": t.f + row0 * t.e, "pixel_m": t.a}
    np.save(cache, z)
    with open(cache + ".json", "w", encoding="utf-8") as f:
        json.dump(meta, f)
    return z, (meta["x0"], meta["y0"], meta["pixel_m"])


def main():
    m80 = PolarDem.from_file(sys.argv[1])
    m240 = PolarDem.from_file(sys.argv[2])
    regions = sys.argv[3:] or list(REGIONS)
    os.makedirs(OUT, exist_ok=True)
    t0 = time.time()
    sun, earth = sun_earth_tables()
    print("sun and earth tables: %d steps, %.0f s" % (sun.shape[0], time.time() - t0), flush=True)
    d, level = distances()
    cosT = np.cos(d / R)
    sinT = np.sin(d / R)
    steps_per_day = 86400 // STEP_S
    starts = (np.arange(N_DAYS) * steps_per_day).astype(np.int64)
    lengths = np.array([m * steps_per_day for m in MISSIONS_D], dtype=np.int64)
    limits_steps = np.array([int(h * 3600 // STEP_S) for _, h in LIMITS], dtype=np.int64)
    limit_kind = np.array([0 if k == "neither" else 1 for k, _ in LIMITS], dtype=np.int64)
    p1 = np.array([m80.x0, m80.y0, m80.pixel_m])
    p2 = np.array([m240.x0, m240.y0, m240.pixel_m])
    z1 = m80.z.astype(np.float64)
    z2 = m240.z.astype(np.float64)
    for region in regions:
        cfg = REGIONS[region]
        if "lat" in cfg:
            cx, cy = PolarDem.project(np.radians(cfg["lat"]), np.radians(cfg["lon"]))
            cx, cy = float(cx), float(cy)
        else:
            cx, cy = cfg["cx"], cfg["cy"]
        z0, m0 = window20_for(region, cx, cy)
        p0 = np.array(m0, dtype=np.float64)
        n = int(round(2 * cfg["half"] / cfg["step"]))
        xs = cx - cfg["half"] + (np.arange(n) + 0.5) * cfg["step"]
        ys = cy + cfg["half"] - (np.arange(n) + 0.5) * cfg["step"]
        X, Y = np.meshgrid(xs, ys)
        rho = np.hypot(X, Y)
        lats = (-np.pi / 2 + 2 * np.arctan(rho / (2 * R))).ravel()
        lons = np.arctan2(X, Y).ravel()
        npts = lats.shape[0]
        nl = len(MISSIONS_D) * len(LIMITS)
        out_pct = np.zeros((npts, nl), dtype=np.uint8)
        out_med = np.zeros((npts, len(MISSIONS_D)), dtype=np.uint8)
        out_ground = np.zeros(npts)
        t1 = time.time()
        # A small first call compiles the kernels and tells how long the rest takes.
        k = min(npts, 200)
        run_grid(lats[:k], lons[:k], cosT, sinT, level, z0.astype(np.float64), p0, z1, p1, z2, p2, sun, earth,
                 starts, lengths, limits_steps, limit_kind, out_pct[:k], out_med[:k], out_ground[:k])
        t2 = time.time()
        print("%s: %d points; first %d took %.0f s (with compiling)" % (region, npts, k, t2 - t1), flush=True)
        z0d = z0.astype(np.float64)
        for a in range(k, npts, 4096):
            b = min(npts, a + 4096)
            run_grid(lats[a:b], lons[a:b], cosT, sinT, level, z0d, p0, z1, p1, z2, p2, sun, earth,
                     starts, lengths, limits_steps, limit_kind, out_pct[a:b], out_med[a:b], out_ground[a:b])
            el = time.time() - t2
            print("  %6d / %d points, %.0f s, about %.0f s left" % (b, npts, el, el / (b - k) * (npts - b)), flush=True)
        layers = []
        for mi, md in enumerate(MISSIONS_D):
            for li, (kind, hours) in enumerate(LIMITS):
                layers.append({"mission_days": md, "limit_kind": kind, "limit_h": hours, "unit": "percent of landing days",
                               "data": out_pct[:, mi * len(LIMITS) + li].reshape(n, n)})
        for mi, md in enumerate(MISSIONS_D):
            layers.append({"mission_days": md, "limit_kind": "median_longest_dark", "limit_h": None,
                           "unit": "hours / 4", "data": out_med[:, mi].reshape(n, n)})
        blob = np.stack([L["data"] for L in layers]).astype(np.uint8)
        blob.tofile(os.path.join(OUT, region + ".bin"))
        meta = {
            "region": region,
            "name": cfg["name"],
            "grid": {"n": n, "step_m": cfg["step"], "x0": cx - cfg["half"], "y0": cy + cfg["half"],
                     "order": "row 0 at the top (largest y), points at cell centres"},
            "projection": "south polar stereographic, R = 1737400 m",
            "layers": [{k2: v for k2, v in L.items() if k2 != "data"} for L in layers],
            "nodata": 255,
            "landing_days": "%s to %s, every day at 00:00 UTC" % (
                FIRST_LANDING.strftime("%Y-%m-%d"),
                (FIRST_LANDING + datetime.timedelta(days=N_DAYS - 1)).strftime("%Y-%m-%d")),
            "rules": "Sun up: any part of the disc above the terrain, eclipses included. Earth in view: centre at "
                     "or above the local horizon. Observer 2 m above the ground. 30 minute steps.",
            "terrain": "NASA LOLA south pole maps: 20 m within 5 km, 80 m to 150 km, 240 m beyond",
            "made": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
            "seconds": round(time.time() - t1),
        }
        with open(os.path.join(OUT, region + ".json"), "w", encoding="utf-8") as f:
            json.dump(meta, f, indent=1)
        g = out_ground
        print("%s done in %.0f s; ground %.0f to %.0f m; share of points with no data %.3f" % (
            region, time.time() - t1, np.nanmin(g), np.nanmax(g), np.isnan(g).mean()), flush=True)
        for L in layers[:9]:
            v = L["data"][L["data"] != 255]
            print("   %2d d, %-7s %3d h: median %3d%%, best %3d%%, spots with 100%%: %.2f%%" % (
                L["mission_days"], L["limit_kind"], L["limit_h"], np.median(v), v.max(), 100 * (v == 100).mean()))
    sys.stdout.flush()
    os._exit(0)


if __name__ == "__main__":
    main()
