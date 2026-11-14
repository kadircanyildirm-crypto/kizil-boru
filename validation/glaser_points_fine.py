"""Horizons from the 20 m LOLA map at the points Gläser et al. list for observers
two metres above the ground (NASA NTRS 20170007365, Table 2).

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

Writes validation/cache/glaser2m_<key>.json with the horizon at the point for
observers 0 m and 2 m up, and an 11 x 11 grid of points 20 m apart around it,
2 m up. The 20 m map windows are cached as .npy files in validation/cache so a
rerun does not read the network again.

Run:  python -I validation/glaser_points_fine.py <80 m map> <240 m map>
"""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "pipeline"))

import numpy as np  # noqa: E402
import rasterio  # noqa: E402
from rasterio.windows import Window  # noqa: E402

from terrain import R_M, PolarDem, horizon  # noqa: E402

CACHE = os.path.join(HERE, "cache")
URL = "/vsicurl/https://pgda.gsfc.nasa.gov/data/LOLA_20mpp/LDEM_80S_20MPP_ADJ.TIF"
HALF_M = 16000.0
ENV = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".TIF",
           GDAL_HTTP_MAX_RETRY="8", GDAL_HTTP_RETRY_DELAY="3")

# Table 2: key, latitude, east longitude, [max average illumination %, solar visibility %, max time in shadow h]
POINTS = [
    ("c1_2m", -89.4398, 222.83, [88.0, 92.1, 112]),
    ("c2_2m", -89.3130, 245.98, [78.1, 82.0, 165]),
    ("s_2m_illum", -89.6866, 197.19, [85.5, 89.4, 66]),
    ("s_2m_visib", -89.7815, 204.70, [82.1, 89.8, 65]),
]


def window(key, x, y):
    path = os.path.join(CACHE, "dem20_%s.npy" % key)
    meta = path + ".json"
    if os.path.exists(path) and os.path.exists(meta):
        with open(meta, encoding="utf-8") as f:
            m = json.load(f)
        return PolarDem(np.load(path), m["x0"], m["y0"], 20.0, -20.0, name="LDEM_80S_20MPP_ADJ.TIF")
    for attempt in range(6):
        try:
            with rasterio.Env(**ENV):
                with rasterio.open(URL) as ds:
                    t = ds.transform
                    col0 = int(np.floor((x - HALF_M - t.c) / t.a))
                    row0 = int(np.floor((t.f - (y + HALF_M)) / -t.e))
                    n = int(round(2 * HALF_M / t.a))
                    z = ds.read(1, window=Window(col0, row0, n, n)).astype(np.float32)
                    x0, y0 = t.c + col0 * t.a, t.f + row0 * t.e
            np.save(path, z)
            with open(meta, "w", encoding="utf-8") as f:
                json.dump({"x0": x0, "y0": y0}, f)
            return PolarDem(z, x0, y0, 20.0, -20.0, name="LDEM_80S_20MPP_ADJ.TIF")
        except rasterio.errors.RasterioIOError:
            time.sleep(3 + 3 * attempt)
    raise RuntimeError("could not read the 20 m map")


def unproject(x, y):
    rho = np.hypot(x, y)
    return np.degrees(-np.pi / 2 + 2 * np.arctan(rho / (2 * R_M))), np.degrees(np.arctan2(x, y))


def main():
    fine80 = PolarDem.from_file(sys.argv[1])
    coarse = PolarDem.from_file(sys.argv[2])
    dist = np.concatenate([np.arange(10.0, 15000.0, 20.0), np.arange(15000.0, 150000.0, 80.0),
                           np.arange(150000.0, 350000.0, 240.0)])
    for key, lat, lon, published in POINTS:
        t0 = time.time()
        x, y = PolarDem.project(np.radians(lat), np.radians(lon))
        dems = [window(key, x, y), fine80, coarse]
        out = {"key": key, "lat": lat, "lon": lon, "published_2m": published, "centre": {}, "grid": []}
        for mast in (0.0, 2.0):
            r = horizon(dems, lat, lon, mast_m=mast, distances_m=dist)
            out["centre"]["%g" % mast] = {"ground_m": round(r["ground_m"], 2),
                                          "horizon_deg": [round(float(v), 4) for v in r["horizon_deg"]]}
        for j in range(-5, 6):
            for i in range(-5, 6):
                la, lo = unproject(x + 20.0 * i, y + 20.0 * j)
                r = horizon(dems, float(la), float(lo), mast_m=2.0, n_az=360, distances_m=dist)
                out["grid"].append({"dx": 20 * i, "dy": 20 * j, "lat": float(la), "lon": float(lo),
                                    "ground_m": round(r["ground_m"], 2),
                                    "horizon_deg": [round(float(v), 3) for v in r["horizon_deg"]]})
        with open(os.path.join(CACHE, "glaser2m_%s.json" % key), "w", encoding="utf-8") as f:
            json.dump(out, f, separators=(",", ":"))
        print("%-12s ground %.1f m  %.0f s" % (key, out["centre"]["2"]["ground_m"], time.time() - t0), flush=True)
    sys.stdout.flush()
    os._exit(0)


if __name__ == "__main__":
    main()
