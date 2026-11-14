"""Check 6, step 2: read NASA's long-term illumination maps at the random points of
compare_pgda_random.mjs and compare with our numbers.

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

Source: NASA Goddard PGDA, product 69, Lunar Polar Illumination (Mazarico et al.
2011). Only the pixels around each point are read, over HTTP range requests.
Output: validation/result_pgda_random.json
Run:  python -I validation/compare_pgda_random.py
"""
import json
import os
import time

import numpy as np
import rasterio

BASE = "/vsicurl/https://pgda.gsfc.nasa.gov/data/MoonIllumination/"
MAPS = {"sun": "AVGVISIB_85S_060M_201608.TIF", "earth": "AVGVISIB_85S_060M_201608_EARTH.TIF"}
HERE = os.path.dirname(os.path.abspath(__file__))


def stats(ours, nasa):
    d = 100.0 * (np.asarray(ours) - np.asarray(nasa))
    return {
        "n": int(len(d)),
        "mean_difference_points": round(float(d.mean()), 2),
        "rms_points": round(float(np.sqrt((d ** 2).mean())), 2),
        "median_abs_points": round(float(np.median(np.abs(d))), 2),
        "within_5_points": round(float((np.abs(d) <= 5).mean()), 3),
        "within_10_points": round(float((np.abs(d) <= 10).mean()), 3),
        "correlation": round(float(np.corrcoef(ours, nasa)[0, 1]), 3),
    }


def main():
    with open(os.path.join(HERE, "pgda_random_ours.json"), encoding="utf-8") as f:
        ours = json.load(f)
    pts = ours["points"]
    nasa = {k: [] for k in MAPS}
    spread = {k: [] for k in MAPS}
    for key, name in MAPS.items():
        with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".TIF",
                          GDAL_HTTP_MAX_RETRY="6", GDAL_HTTP_RETRY_DELAY="2"):
            with rasterio.open(BASE + name) as ds:
                t = ds.transform
                scale = ds.scales[0]
                for p in pts:
                    col = int(np.floor((p["x"] - t.c) / t.a))
                    row = int(np.floor((p["y"] - t.f) / t.e))
                    for attempt in range(6):
                        try:
                            win = ds.read(1, window=rasterio.windows.Window(col - 1, row - 1, 3, 3))
                            break
                        except rasterio.errors.RasterioIOError:
                            # The network dropped a block; wait and ask again.
                            time.sleep(2 + 2 * attempt)
                    else:
                        raise RuntimeError("could not read the NASA map after six attempts")
                    win = win.astype(np.float64) * scale
                    nasa[key].append(float(win[1, 1]))
                    spread[key].append(float(win.max() - win.min()))
    out = {"source": "NASA Goddard PGDA product 69, AVGVISIB_85S_060M_201608 (Sun) and _EARTH",
           "sourceUrl": "https://pgda.gsfc.nasa.gov/products/69",
           "points": len(pts), "within_km_of_pole": ours["points_within_km"], "span": ours["span"],
           "definition": ours["definition"], "results": {}}
    calm = np.array(spread["sun"]) <= 0.05
    for mast in ("0", "2"):
        o_sun = np.array([p["ours"][mast]["sun"] for p in pts])
        o_earth = np.array([p["ours"][mast]["earth"] for p in pts])
        n_sun, n_earth = np.array(nasa["sun"]), np.array(nasa["earth"])
        out["results"]["mast_%s_m" % mast] = {
            "sun_all_points": stats(o_sun, n_sun),
            "sun_where_nasa_neighbours_agree_within_5_points": stats(o_sun[calm], n_sun[calm]),
            "sun_where_nasa_neighbours_differ_more": stats(o_sun[~calm], n_sun[~calm]) if (~calm).sum() > 2 else None,
            "earth_all_points": stats(o_earth, n_earth),
        }
    out["nasa_sun_share_range"] = [round(float(np.min(nasa["sun"])), 3), round(float(np.max(nasa["sun"])), 3)]
    with open(os.path.join(HERE, "result_pgda_random.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1)
    print(json.dumps(out["results"], indent=1))
    print("NASA sun share over the points:", out["nasa_sun_share_range"], "| calm points:", int(calm.sum()), "of", len(pts))


if __name__ == "__main__":
    main()
    # GDAL's network layer can keep Python from exiting on Windows; leave directly.
    import sys
    sys.stdout.flush()
    os._exit(0)
