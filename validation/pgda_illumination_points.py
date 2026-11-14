"""Read NASA's published long-term illumination and Earth visibility at our sites.

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

Source: NASA Goddard PGDA, product 69, "Lunar Polar Illumination" (E. Mazarico).
The maps give, for every pixel, the share of hourly time steps over 18.6 years in
which any part of the Sun's disc (or of the Earth's disc) is visible.
We do not download the maps. We read only the few pixels around each site over
HTTP range requests.

Output: validation/pgda_points.json
Run:  python -I validation/pgda_illumination_points.py
"""
import json
import os

import numpy as np
import rasterio

BASE = "/vsicurl/https://pgda.gsfc.nasa.gov/data/MoonIllumination/"
MAPS = {
    "sun_85S_60m": "AVGVISIB_85S_060M_201608.TIF",
    "earth_85S_60m": "AVGVISIB_85S_060M_201608_EARTH.TIF",
    "sun_75S_120m": "AVGVISIB_75S_120M_201608.TIF",
    "earth_75S_120m": "AVGVISIB_75S_120M_201608_EARTH.TIF",
}
R_M = 1737400.0
HERE = os.path.dirname(os.path.abspath(__file__))


def project(lat_deg, lon_deg):
    lat, lon = np.radians(lat_deg), np.radians(lon_deg)
    rho = 2.0 * R_M * np.tan((np.pi / 2 + lat) / 2.0)
    return rho * np.sin(lon), rho * np.cos(lon)


def main():
    with open(os.path.join(HERE, "..", "data", "sites.json"), encoding="utf-8") as f:
        sites = [s for s in json.load(f)["sites"] if s["lat"] < -75.0]
    out = {"source": "NASA Goddard PGDA product 69, Lunar Polar Illumination",
           "sourceUrl": "https://pgda.gsfc.nasa.gov/products/69", "maps": {}, "sites": {}}
    for key, name in MAPS.items():
        with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".TIF"):
            with rasterio.open(BASE + name) as ds:
                t = ds.transform
                info = {"file": name, "size": [ds.width, ds.height], "dtype": ds.dtypes[0],
                        "pixel_m": abs(t.a), "x0": t.c, "y0": t.f, "nodata": ds.nodata,
                        "scale": ds.scales[0], "offset": ds.offsets[0], "tags": dict(ds.tags())}
                out["maps"][key] = info
                print(key, info["size"], info["dtype"], "pixel", info["pixel_m"], "scale", info["scale"], "nodata", info["nodata"])
                for s in sites:
                    x, y = project(s["lat"], s["lon"])
                    col = int(np.floor((x - t.c) / t.a))
                    row = int(np.floor((y - t.f) / t.e))
                    if not (3 <= col < ds.width - 3 and 3 <= row < ds.height - 3):
                        continue
                    win = ds.read(1, window=rasterio.windows.Window(col - 3, row - 3, 7, 7)).astype(np.float64)
                    win = win * info["scale"] + info["offset"]
                    rec = {"pixel": float(win[3, 3]), "min3x3": float(win[2:5, 2:5].min()),
                           "max3x3": float(win[2:5, 2:5].max()), "max7x7": float(win.max())}
                    out["sites"].setdefault(s["id"], {})[key] = rec
                    print("   %-22s pixel %.4f  3x3 %.4f..%.4f  7x7 max %.4f" % (
                        s["id"], rec["pixel"], rec["min3x3"], rec["max3x3"], rec["max7x7"]))
    with open(os.path.join(HERE, "pgda_points.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1)
    print("saved pgda_points.json")


if __name__ == "__main__":
    main()
    # GDAL's network layer can keep Python from exiting on Windows; leave directly.
    import sys
    sys.stdout.flush()
    os._exit(0)
