"""A shaded relief picture of the Mons Mouton area for the site picker.

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

60 km x 60 km around the IM-2 Athena landing site, from NASA's 80 m LOLA map,
added to data/terrain/manifest.json as a map view. Illustration only, not
real lighting.

Run:  python -I pipeline/make_region_relief.py <80 m map>
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import numpy as np  # noqa: E402

from make_browser_terrain import relief  # noqa: E402
from terrain import PolarDem  # noqa: E402

ROOT = os.path.normpath(os.path.join(HERE, ".."))
OUT = os.path.join(ROOT, "data", "terrain")
LAT, LON, HALF_M = -84.7906, 29.1957, 30000.0


def main():
    m80 = PolarDem.from_file(sys.argv[1])
    cx, cy = PolarDem.project(np.radians(LAT), np.radians(LON))
    half_px = int(round(HALF_M / m80.pixel_m))
    col = int(round((cx - m80.x0) / m80.dx))
    row = int(round((m80.y0 - cy) / -m80.dy))
    z = m80.z[row - half_px:row + half_px, col - half_px:col + half_px]
    x0 = m80.x0 + (col - half_px) * m80.dx
    y0 = m80.y0 + (row - half_px) * m80.dy
    crop = PolarDem(z, x0, y0, m80.dx, m80.dy, name="mons-mouton")
    img, px = relief(crop, 1)
    img.save(os.path.join(OUT, "relief_mouton.png"), optimize=True)
    with open(os.path.join(OUT, "manifest.json"), encoding="utf-8") as f:
        man = json.load(f)
    man["relief_mouton"] = {"file": "relief_mouton.png", "n": img.size[0], "pixel_m": px, "x0": x0, "y0": y0,
                            "note": "shaded relief for orientation, not real lighting; centred on IM-2 Athena"}
    with open(os.path.join(OUT, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(man, f, indent=1)
    print("relief_mouton.png", img.size, "pixel", px, "m, bytes", os.path.getsize(os.path.join(OUT, "relief_mouton.png")))


if __name__ == "__main__":
    main()
