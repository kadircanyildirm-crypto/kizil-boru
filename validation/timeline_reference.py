"""Check 3: independent brute force numbers for the durations.

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

For a few test points on a smooth Moon (no terrain) this steps through 90 days in
10 minute steps with SPICE and counts: hours with the Sun up (any part of the
disc above the horizon), hours with the Earth's centre above the horizon, hours
with both, hours with neither, and the longest unbroken stretch of each gap.
The JavaScript engine must reproduce these numbers (tests/timeline.test.mjs).
Run:  SPICE_KERNELS=<folder> python validation/timeline_reference.py
"""
import datetime
import json
import os

import numpy as np
import spiceypy as sp

import spice_ref

POINTS = [
    ("lat -85, lon 0", 0.0, -85.0),
    ("lat -89, lon 45", 45.0, -89.0),
    ("Apollo 11 area", 23.47314, 0.67416),
]
START = datetime.datetime(2026, 11, 14)
DAYS = 90
STEP_S = 600
R_SUN_KM = 695700.0


def longest_run_hours(flags):
    best = run = 0
    for f in flags:
        run = run + 1 if f else 0
        best = max(best, run)
    return best * STEP_S / 3600.0


def main():
    spice_ref.load_kernels()
    t0 = (START - datetime.datetime(1970, 1, 1)).total_seconds()
    n = DAYS * 86400 // STEP_S + 1
    et0 = sp.str2et(START.strftime("%Y-%m-%dT%H:%M:%S"))
    out = []
    for name, lon, lat in POINTS:
        sun_up = np.zeros(n, dtype=bool)
        earth_up = np.zeros(n, dtype=bool)
        for i in range(n):
            et = et0 + i * STEP_S
            _, el_s, dist_s = spice_ref.azel("SUN", et, lat, lon)
            _, el_e, _ = spice_ref.azel("EARTH", et, lat, lon)
            sun_up[i] = el_s > -np.degrees(np.arcsin(R_SUN_KM / dist_s))
            earth_up[i] = el_e >= 0.0
        h = STEP_S / 3600.0
        row = {
            "point": name, "lon_e": lon, "lat": lat,
            "sun_hours": float(sun_up.sum() * h),
            "earth_hours": float(earth_up.sum() * h),
            "both_hours": float((sun_up & earth_up).sum() * h),
            "neither_hours": float((~sun_up & ~earth_up).sum() * h),
            "longest_dark_hours": longest_run_hours(~sun_up),
            "longest_no_earth_hours": longest_run_hours(~earth_up),
            "longest_neither_hours": longest_run_hours(~sun_up & ~earth_up),
        }
        out.append(row)
        print(row)
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tests", "spice_timeline_reference.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"source": "NAIF SPICE, DE440, MOON_ME, smooth sphere, brute force",
                   "t0_unix": t0, "days": DAYS, "step_s": STEP_S, "points": out}, f, indent=1)
    print("saved", os.path.normpath(path))


if __name__ == "__main__":
    main()
