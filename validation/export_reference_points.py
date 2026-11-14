"""Save JPL Horizons answers as a JSON file the JavaScript tests can read.

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

The test in tests/engine.test.mjs compares the browser engine with these numbers.
Run:  python validation/export_reference_points.py
"""
import json
import os

import horizons

# Generic test points (east longitude, latitude) and two test months.
POINTS = [
    ("lat -85, lon 0", 0.0, -85.0),
    ("south pole", 0.0, -90.0),
    ("lat -88, lon 120", 120.0, -88.0),
    ("Apollo 11 area", 23.47314, 0.67416),
    ("lat 45, lon -150 (far side)", -150.0, 45.0),
]
SPANS = [
    ("2026-11-14 00:00", "2026-12-14 00:00", "3 h"),
    ("2033-03-01 00:00", "2033-03-31 00:00", "3 h"),
    ("1969-07-10 00:00", "1969-07-30 00:00", "3 h"),
]


def main():
    out = []
    for name, lon, lat in POINTS:
        for body in ("sun", "earth"):
            rows = []
            for start, stop, step in SPANS:
                for jd, az, el in horizons.azel(body, lon, lat, 0.0, start, stop, step):
                    rows.append([round((jd - 2440587.5) * 86400.0, 3), az, el])
            out.append({"point": name, "lon_e": lon, "lat": lat, "body": body, "rows": rows})
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tests", "horizons_reference.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump({
            "source": "JPL Horizons System API, observer on the lunar surface, apparent azimuth and "
                      "elevation, airless, DE441, MEAN_ME frame",
            "columns": ["unix_seconds_utc", "azimuth_deg", "elevation_deg"],
            "points": out,
        }, f)
    print("saved", os.path.normpath(path), sum(len(p["rows"]) for p in out), "rows")


if __name__ == "__main__":
    main()
