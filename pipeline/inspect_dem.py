"""Look at a downloaded elevation map before trusting it.

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

Prints the map's own description (projection, pixel size, extent) and reads the
height at a few places whose height is published elsewhere. If our projection
formula or the map orientation were wrong, these would not match.
Run:  python -I pipeline/inspect_dem.py <map.TIF>
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import numpy as np  # noqa: E402
import rasterio  # noqa: E402

from terrain import PolarDem  # noqa: E402

# (name, latitude, east longitude, published height in metres or None, where from)
CHECKS = [
    ("Odysseus landing site", -80.13, 1.44, 2579.0, "NASA LRO page: 2,579 m"),
    ("Shackleton crater centre", -89.67, 129.78, None, "deep crater floor expected, about -2.8 km"),
    ("Shackleton rim site S", -89.7849, 203.97, None, "rim expected well above the floor"),
    ("South pole", -90.0, 0.0, None, ""),
    ("Athena landing site", -84.7906, 29.1957, None, ""),
]


def main():
    path = sys.argv[1]
    with rasterio.open(path) as ds:
        print("size      ", ds.width, "x", ds.height, ds.dtypes[0], "nodata", ds.nodata)
        print("transform ", tuple(round(v, 3) for v in ds.transform)[:6])
        print("bounds    ", tuple(round(v, 1) for v in ds.bounds))
        print("crs       ", (ds.crs.to_wkt() if ds.crs else "none")[:400])
        print("scale/off ", ds.scales, ds.offsets, ds.units)
    dem = PolarDem.from_file(path)
    z = dem.z
    print("heights    min %.1f  max %.1f  mean %.1f  NaN %.3f%%" % (
        np.nanmin(z), np.nanmax(z), np.nanmean(z), 100.0 * np.isnan(z).mean()))
    edge_lat = -90.0 + np.degrees(2 * np.arctan(abs(dem.x0) / (2 * 1737400.0)))
    print("map edge is at latitude %.2f" % edge_lat)
    for name, lat, lon, published, note in CHECKS:
        h = float(dem.sample(np.radians(np.array(lat)), np.radians(np.array(lon))))
        extra = "" if published is None else "  published %.0f  difference %+.0f m" % (published, h - published)
        print("%-26s %9.1f m%s  %s" % (name, h, extra, note))


if __name__ == "__main__":
    main()
