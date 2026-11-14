"""Terrain horizons from the 20 m LOLA map, for comparing with published studies.

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

The best lit spots on polar ridges are only 20 to 40 m wide (Gläser et al.,
NASA NTRS 20170007365). An 80 m map cannot resolve them, so for the comparison
with that study we work out horizons from the 20 m map that study's resolution
matches. The 20 m map is 2.6 GB; we read only a 32 km square around each site
over HTTP range requests.

Near ground comes from the 20 m map, ground beyond 15 km from the 80 m map,
ground beyond 150 km from the 240 m map.

For each site this writes, into validation/cache/fine_<id>.json:
  - the horizon at the site for observers on the ground, 2 m and 10 m up
  - the horizons of an 11 x 11 grid of points 20 m apart around the site
    (within 100 m), on the ground, because a published spot and ours may sit a
    pixel or two apart
  - the height uncertainty from NASA's 20 m error map along each horizon

Run:  python -I pipeline/make_horizons_fine.py <80 m map> <240 m map>
"""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import numpy as np  # noqa: E402
import rasterio  # noqa: E402
from rasterio.windows import Window  # noqa: E402

from terrain import R_M, PolarDem, destination, horizon  # noqa: E402

ROOT = os.path.normpath(os.path.join(HERE, ".."))
OUT = os.path.join(ROOT, "validation", "cache")
URL = "/vsicurl/https://pgda.gsfc.nasa.gov/data/LOLA_20mpp/"
SITES = ["shackleton-rim", "connecting-ridge-c1", "connecting-ridge-c2", "im2-athena"]
HALF_M = 16000.0
GRID = 5  # points each side of the centre, 20 m apart
ENV = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".TIF",
           GDAL_HTTP_MAX_RETRY="8", GDAL_HTTP_RETRY_DELAY="3")


def read_window(name, x, y):
    """A square of the 20 m map (or its error map) centred on x, y."""
    for attempt in range(6):
        try:
            with rasterio.Env(**ENV):
                with rasterio.open(URL + name) as ds:
                    t = ds.transform
                    col0 = int(np.floor((x - HALF_M - t.c) / t.a))
                    row0 = int(np.floor((t.f - (y + HALF_M)) / -t.e))
                    n = int(round(2 * HALF_M / t.a))
                    z = ds.read(1, window=Window(col0, row0, n, n)).astype(np.float32)
                    return PolarDem(z, t.c + col0 * t.a, t.f + row0 * t.e, t.a, t.e, name=name)
        except rasterio.errors.RasterioIOError:
            time.sleep(3 + 3 * attempt)
    raise RuntimeError("could not read " + name)


def unproject(x, y):
    rho = np.hypot(x, y)
    return np.degrees(-np.pi / 2 + 2 * np.arctan(rho / (2 * R_M))), np.degrees(np.arctan2(x, y))


def distances():
    return np.concatenate([
        np.arange(10.0, 15000.0, 20.0),
        np.arange(15000.0, 150000.0, 80.0),
        np.arange(150000.0, 350000.0, 240.0),
    ])


def main():
    fine80 = PolarDem.from_file(sys.argv[1])
    coarse = PolarDem.from_file(sys.argv[2])
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(ROOT, "data", "sites.json"), encoding="utf-8") as f:
        sites = {s["id"]: s for s in json.load(f)["sites"]}
    dist = distances()
    for sid in SITES:
        s = sites[sid]
        x, y = PolarDem.project(np.radians(s["lat"]), np.radians(s["lon"]))
        t0 = time.time()
        m20 = read_window("LDEM_80S_20MPP_ADJ.TIF", x, y)
        e20 = read_window("LDEM_80S_20MPP_ADJ_ERR.TIF", x, y)
        dems = [m20, fine80, coarse]
        out = {"id": sid, "lat": s["lat"], "lon": s["lon"], "az_step_deg": 0.5,
               "maps": ["LDEM_80S_20MPP_ADJ.TIF (within 15 km)", fine80.name, coarse.name],
               "centre": {}, "grid": {"step_m": 20.0, "half": GRID, "points": []}}
        for mast in (0.0, 2.0, 10.0):
            r = horizon(dems, s["lat"], s["lon"], mast_m=mast, distances_m=dist)
            rec = {"ground_m": round(r["ground_m"], 2),
                   "horizon_deg": [round(float(v), 4) for v in r["horizon_deg"]],
                   "horizon_dist_km": [round(float(v), 3) for v in r["horizon_dist_km"]]}
            if mast == 0.0:
                # Height uncertainty at the site and at the ground that forms the horizon.
                az = np.radians(np.arange(720) * 0.5)
                la2, lo2 = destination(np.radians(s["lat"]), np.radians(s["lon"]), az, r["horizon_dist_km"] * 1000.0 / R_M)
                sig_far = e20.sample(la2, lo2)
                sig_site = float(e20.sample(np.radians(np.array(s["lat"])), np.radians(np.array(s["lon"]))))
                rec["err_site_m"] = round(sig_site, 2)
                rec["err_horizon_m"] = [None if np.isnan(v) else round(float(v), 2) for v in sig_far]
            out["centre"]["%g" % mast] = rec
        for j in range(-GRID, GRID + 1):
            for i in range(-GRID, GRID + 1):
                la, lo = unproject(x + 20.0 * i, y + 20.0 * j)
                r = horizon(dems, float(la), float(lo), mast_m=0.0, n_az=360, distances_m=dist)
                out["grid"]["points"].append({"dx": 20 * i, "dy": 20 * j, "lat": round(float(la), 6),
                                              "lon": round(float(lo), 6), "ground_m": round(r["ground_m"], 2),
                                              "horizon_deg": [round(float(v), 3) for v in r["horizon_deg"]]})
        with open(os.path.join(OUT, "fine_%s.json" % sid), "w", encoding="utf-8") as f:
            json.dump(out, f, separators=(",", ":"))
        c = out["centre"]["0"]
        h80 = horizon([fine80, coarse], s["lat"], s["lon"], mast_m=0.0)
        print("%-22s ground 20m %.1f m vs 80m %.1f m | horizon max 20m %.2f vs 80m %.2f deg | site error %.1f m | %.0f s" % (
            sid, c["ground_m"], h80["ground_m"], max(c["horizon_deg"]), float(h80["horizon_deg"].max()),
            c["err_site_m"], time.time() - t0), flush=True)
    sys.stdout.flush()
    # GDAL's network layer can keep Python from exiting on Windows; leave directly.
    os._exit(0)


if __name__ == "__main__":
    main()
