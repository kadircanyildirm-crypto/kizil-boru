"""Terrain horizons for listed sites outside the south polar cap.

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

Between 60 S and 60 N: SLDEM2015, the merged elevation model from NASA's LOLA
laser altimeter and the Terrain Camera of JAXA's SELENE (Kaguya) (Barker et al.
2016), as published in the NASA PDS at MIT:
    near ground, within 25 km:   512 pixels per degree tiles (about 59 m)
    far ground, to 200 km:       128 pixels per degree global map (about 237 m)
The files are raw 32 bit floats, heights in km above the 1737.4 km sphere, rows
from north to south. We read only the rows and columns around each site, with
HTTP range requests; nothing else is downloaded.

South of 60 S (Chandrayaan-3): NASA Goddard's LOLA south pole maps, 60 m near
the site (read over the network) and the local 240 m map beyond.

Writes data/horizons/<id>.json for each site and adds it to the index.
Run:  python -I pipeline/make_horizons_sldem.py <240 m south pole map>
"""
import datetime
import http.client
import json
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import numpy as np  # noqa: E402

from terrain import R_M, PolarDem, horizon  # noqa: E402

ROOT = os.path.normpath(os.path.join(HERE, ".."))
OUT = os.path.join(ROOT, "data", "horizons")
HOST = "imbrium.mit.edu"
TILE_DIR = "/DATA/SLDEM2015/TILES/FLOAT_IMG/"
GLOBAL_128 = "/DATA/SLDEM2015/GLOBAL/FLOAT_IMG/SLDEM2015_128_60S_60N_000_360_FLOAT.IMG"
NEAR_M = 25000.0
FAR_M = 200000.0
MASTS = (0.0, 2.0, 10.0)
SITES = ["apollo-11", "apollo-12", "apollo-14", "apollo-15", "apollo-16", "apollo-17", "blue-ghost-1",
         "slim", "hakuto-r-m1", "reiner-gamma", "change-6", "chandrayaan-3"]

_local = threading.local()
_bytes = [0]


def fetch(path, offset, length):
    """Bytes [offset, offset+length) of a file on the MIT server, with retries."""
    for attempt in range(8):
        try:
            conn = getattr(_local, "conn", None)
            if conn is None:
                conn = http.client.HTTPSConnection(HOST, timeout=60)
                _local.conn = conn
            conn.request("GET", path, headers={"Range": "bytes=%d-%d" % (offset, offset + length - 1),
                                               "User-Agent": "lunar-site-tool/0.1"})
            r = conn.getresponse()
            data = r.read()
            if r.status != 206 or len(data) != length:
                raise IOError("status %d, %d bytes" % (r.status, len(data)))
            _bytes[0] += length
            return data
        except Exception:
            try:
                _local.conn.close()
            except Exception:
                pass
            _local.conn = None
            time.sleep(1 + 2 * attempt)
    raise IOError("could not read %s at %d" % (path, offset))


class EquiDem:
    """Heights on a latitude and longitude grid (simple cylindrical)."""

    def __init__(self, z, lat_top, lon_left, ppd, name):
        self.z = z  # metres
        self.lat_top = lat_top  # latitude of the centre of the first row
        self.lon_left = lon_left  # longitude of the centre of the first column
        self.ppd = ppd
        self.name = name
        self.pixel_m = R_M * np.pi / 180.0 / ppd

    def sample(self, lat, lon):
        la = np.degrees(lat)
        lo = np.degrees(lon)
        row = (self.lat_top - la) * self.ppd
        col = np.mod(lo - self.lon_left, 360.0) * self.ppd
        r0 = np.floor(row).astype(np.int64)
        c0 = np.floor(col).astype(np.int64)
        ok = (r0 >= 0) & (c0 >= 0) & (r0 < self.z.shape[0] - 1) & (c0 < self.z.shape[1] - 1)
        r0c = np.clip(r0, 0, self.z.shape[0] - 2)
        c0c = np.clip(c0, 0, self.z.shape[1] - 2)
        fr = row - r0
        fc = col - c0
        z = self.z
        v = (z[r0c, c0c] * (1 - fr) * (1 - fc) + z[r0c, c0c + 1] * (1 - fr) * fc
             + z[r0c + 1, c0c] * fr * (1 - fc) + z[r0c + 1, c0c + 1] * fr * fc)
        return np.where(ok, v, np.nan)


def window_bounds(lat, lon, half_m, ppd):
    """Global pixel rows and columns (from 60 N and from 0 E) around a point."""
    dlat = np.degrees(half_m / R_M)
    dlon = dlat / max(np.cos(np.radians(lat)), 0.05)
    r0 = int(np.floor((60.0 - (lat + dlat)) * ppd))
    r1 = int(np.ceil((60.0 - (lat - dlat)) * ppd))
    c0 = int(np.floor((lon - dlon) * ppd))
    c1 = int(np.ceil((lon + dlon) * ppd))
    return r0, r1, c0, c1


def read_global128(lat, lon):
    ppd, ncol = 128, 46080
    r0, r1, c0, c1 = window_bounds(lat, lon, FAR_M, ppd)
    z = np.empty((r1 - r0, c1 - c0), dtype=np.float32)
    jobs = []
    with ThreadPoolExecutor(16) as pool:
        for r in range(r0, r1):
            c = c0
            while c < c1:
                cm = c % ncol
                n = min(c1 - c, ncol - cm)
                jobs.append((r - r0, c - c0, n, pool.submit(fetch, GLOBAL_128, r * ncol * 4 + cm * 4, n * 4)))
                c += n
        for i, j, n, fut in jobs:
            z[i, j:j + n] = np.frombuffer(fut.result(), dtype="<f4")
    return EquiDem(z * 1000.0, 60.0 - (r0 + 0.5) / ppd, (c0 + 0.5) / ppd, ppd, "SLDEM2015_128 (237 m)")


LAT_BANDS = ["30N_60N", "00N_30N", "30S_00S", "60S_30S"]


def read_tiles512(lat, lon):
    ppd, tile_rows, tile_cols, ncol = 512, 15360, 23040, 184320
    r0, r1, c0, c1 = window_bounds(lat, lon, NEAR_M, ppd)
    z = np.empty((r1 - r0, c1 - c0), dtype=np.float32)
    jobs = []
    with ThreadPoolExecutor(16) as pool:
        for r in range(r0, r1):
            band, lr = divmod(r, tile_rows)
            c = c0
            while c < c1:
                cm = c % ncol
                tcol, lc = divmod(cm, tile_cols)
                n = min(c1 - c, tile_cols - lc)
                name = "SLDEM2015_512_%s_%03d_%03d_FLOAT.IMG" % (LAT_BANDS[band], 45 * tcol, 45 * (tcol + 1))
                jobs.append((r - r0, c - c0, n, pool.submit(fetch, TILE_DIR + name, lr * tile_cols * 4 + lc * 4, n * 4)))
                c += n
        for i, j, n, fut in jobs:
            z[i, j:j + n] = np.frombuffer(fut.result(), dtype="<f4")
    return EquiDem(z * 1000.0, 60.0 - (r0 + 0.5) / ppd, (c0 + 0.5) / ppd, ppd, "SLDEM2015_512 (59 m)")


def read_polar60(lat, lon):
    """60 m LOLA south pole map around a point south of 60 S, over the network."""
    import rasterio
    from rasterio.windows import Window
    url = "/vsicurl/https://pgda.gsfc.nasa.gov/data/LOLA_20mpp/LDEM_60S_60MPP_ADJ.TIF"
    x, y = PolarDem.project(np.radians(lat), np.radians(lon))
    env = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".TIF",
               GDAL_HTTP_MAX_RETRY="8", GDAL_HTTP_RETRY_DELAY="3")
    with rasterio.Env(**env):
        with rasterio.open(url) as ds:
            t = ds.transform
            col0 = int(np.floor((x - NEAR_M - t.c) / t.a))
            row0 = int(np.floor((t.f - (y + NEAR_M)) / -t.e))
            n = int(round(2 * NEAR_M / t.a))
            z = ds.read(1, window=Window(col0, row0, n, n)).astype(np.float32)
            return PolarDem(z, t.c + col0 * t.a, t.f + row0 * t.e, t.a, t.e, name="LDEM_60S_60MPP_ADJ.TIF")


def main():
    coarse240 = PolarDem.from_file(sys.argv[1])
    with open(os.path.join(ROOT, "data", "sites.json"), encoding="utf-8") as f:
        sites = {s["id"]: s for s in json.load(f)["sites"]}
    with open(os.path.join(OUT, "index.json"), encoding="utf-8") as f:
        index = json.load(f)
    for sid in SITES:
        s = sites[sid]
        t0 = time.time()
        before = _bytes[0]
        if s["lat"] < -60:
            near = read_polar60(s["lat"], s["lon"])
            dems = [near, coarse240]
            names = ["LDEM_60S_60MPP_ADJ.TIF (within 25 km)", coarse240.name]
            dist = np.concatenate([np.arange(15.0, NEAR_M, 30.0), np.arange(NEAR_M, FAR_M, 200.0)])
        else:
            near = read_tiles512(s["lat"], s["lon"])
            far = read_global128(s["lat"], s["lon"])
            dems = [near, far]
            names = ["SLDEM2015 512 px/deg (within 25 km)", "SLDEM2015 128 px/deg (to 200 km)"]
            dist = np.concatenate([np.arange(15.0, NEAR_M, 30.0), np.arange(NEAR_M, FAR_M, 200.0)])
        res = {m: horizon(dems, s["lat"], s["lon"], mast_m=m, distances_m=dist) for m in MASTS}
        r2 = res[2.0]
        doc = {
            "id": sid,
            "lat": s["lat"],
            "lon": s["lon"],
            "ground_m": round(r2["ground_m"], 1),
            "mast_m": 2.0,
            "az_step_deg": r2["az_step_deg"],
            "horizon_deg": [round(float(v), 4) for v in r2["horizon_deg"]],
            "horizon_dist_km": [round(float(v), 3) for v in r2["horizon_dist_km"]],
            "masts": {("%g" % m): [round(float(v), 4) for v in res[m]["horizon_deg"]] for m in MASTS},
            "dem": names,
            "samples_without_data": r2["samples_without_data"],
            "samples_total": r2["samples_total"],
            "made": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        }
        with open(os.path.join(OUT, sid + ".json"), "w", encoding="utf-8") as f:
            json.dump(doc, f, separators=(",", ":"))
        index[sid] = sid + ".json"
        hz = r2["horizon_deg"]
        print("%-14s ground %7.1f m (listed %s) | horizon %5.2f to %5.2f deg | read %.1f MB | %.0f s" % (
            sid, r2["ground_m"], s.get("groundM", "-"), hz.min(), hz.max(), (_bytes[0] - before) / 1e6,
            time.time() - t0), flush=True)
    with open(os.path.join(OUT, "index.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, indent=1)
    print("total read %.1f MB" % (_bytes[0] / 1e6))
    sys.stdout.flush()
    os._exit(0)


if __name__ == "__main__":
    main()
