"""20 m terrain tiles for the area around the south pole, so points the user
clicks there get the same detail as the listed ridge sites.

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

Reads a 100 km x 100 km square centred on the pole from NASA's 20 m LOLA map
(LDEM_80S_20MPP_ADJ.TIF, PGDA product 90) over HTTP range requests, keeps a copy
in raw/ (not published), and cuts it into 256 x 256 tiles in
data/terrain/tiles20/, stored like the 80 m tiles: uint16, height = value *
0.25 - 7500, 65535 for no data. The manifest gets a "tiles20" entry.

Run:  python -I pipeline/make_inner_tiles.py
"""
import json
import os
import sys
import time

import numpy as np
import rasterio
from rasterio.windows import Window

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
URL = "/vsicurl/https://pgda.gsfc.nasa.gov/data/LOLA_20mpp/LDEM_80S_20MPP_ADJ.TIF"
RAW = os.path.join(ROOT, "raw", "lola_80s_20m_inner")
OUT = os.path.join(ROOT, "data", "terrain")
HALF_M = 50000.0
TILE = 256
SCALE = 0.25
OFFSET = -7500.0
ENV = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".TIF",
           GDAL_HTTP_MAX_RETRY="8", GDAL_HTTP_RETRY_DELAY="3")


def read_inner():
    path = os.path.join(RAW, "inner_100km.npy")
    meta_path = path + ".json"
    if os.path.exists(path) and os.path.exists(meta_path):
        with open(meta_path, encoding="utf-8") as f:
            return np.load(path), json.load(f)
    os.makedirs(RAW, exist_ok=True)
    with rasterio.Env(**ENV):
        with rasterio.open(URL) as ds:
            t = ds.transform
            col0 = int(round((-HALF_M - t.c) / t.a))
            row0 = int(round((t.f - HALF_M) / -t.e))
            n = int(round(2 * HALF_M / t.a))
            z = np.empty((n, n), dtype=np.float32)
            for r in range(0, n, 500):
                h = min(500, n - r)
                for attempt in range(8):
                    try:
                        z[r:r + h] = ds.read(1, window=Window(col0, row0 + r, n, h))
                        break
                    except rasterio.errors.RasterioIOError:
                        time.sleep(3 + 3 * attempt)
                else:
                    raise RuntimeError("could not read rows %d-%d" % (r, r + h))
                print("  rows %5d-%5d read" % (r, r + h), flush=True)
            meta = {"x0": t.c + col0 * t.a, "y0": t.f + row0 * t.e, "pixel_m": t.a, "n": n,
                    "source": "LDEM_80S_20MPP_ADJ.TIF, NASA Goddard PGDA product 90"}
    np.save(path, z)
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(meta, f)
    return z, meta


def main():
    z, meta = read_inner()
    n = z.shape[0]
    print("inner map", z.shape, "height %.1f to %.1f m, no data %.4f%%" % (
        np.nanmin(z), np.nanmax(z), 100.0 * np.isnan(z).mean()))
    assert np.nanmin(z) > OFFSET and np.nanmax(z) < OFFSET + 65534 * SCALE
    folder = os.path.join(OUT, "tiles20")
    os.makedirs(folder, exist_ok=True)
    count = int(np.ceil(n / TILE))
    total = 0
    for ty in range(count):
        for tx in range(count):
            tile = np.full((TILE, TILE), 65535, dtype="<u2")
            part = z[ty * TILE:(ty + 1) * TILE, tx * TILE:(tx + 1) * TILE]
            vals = np.round((part - OFFSET) / SCALE)
            vals = np.where(np.isnan(part), 65535, vals)
            tile[:part.shape[0], :part.shape[1]] = vals.astype("<u2")
            p = os.path.join(folder, "%02d_%02d.bin" % (ty, tx))
            tile.tofile(p)
            total += os.path.getsize(p)
    man_path = os.path.join(OUT, "manifest.json")
    with open(man_path, encoding="utf-8") as f:
        man = json.load(f)
    man["tiles20"] = {"folder": "tiles20/", "name": "RR_CC.bin (row, column)", "tile_px": TILE, "count": count,
                      "pixel_m": meta["pixel_m"], "x0": meta["x0"], "y0": meta["y0"], "map_px": n,
                      "dtype": "uint16 little endian", "scale": SCALE, "offset": OFFSET, "nodata": 65535,
                      "source": meta["source"], "area": "100 km x 100 km centred on the south pole"}
    man["use"]["near20_km"] = 5.0
    man["use"]["steps_m"]["near20"] = [10.0, 20.0]
    with open(man_path, "w", encoding="utf-8") as f:
        json.dump(man, f, indent=1)
    print("tiles20: %d files, %.1f MB" % (count * count, total / 1e6))
    sys.stdout.flush()
    os._exit(0)


if __name__ == "__main__":
    main()
