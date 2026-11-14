"""Check 1: does our SPICE reference agree with JPL Horizons?

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

For a handful of test points on the Moon and one month of time steps, compare the
azimuth and elevation of the Sun and the Earth from validation/spice_ref.py with
the values JPL Horizons gives for the same site and instant.
Run:  SPICE_KERNELS=<folder> python validation/compare_spice_horizons.py
"""
import json
import os

import numpy as np

import horizons
import spice_ref

# Generic test points (east longitude, latitude), not a product decision.
POINTS = [
    ("lat -85, lon 0", 0.0, -85.0),
    ("south pole", 0.0, -90.0),
    ("lat -88, lon 120", 120.0, -88.0),
    ("Apollo 11 area", 23.47314, 0.67416),
    ("lat 45, lon -150 (far side)", -150.0, 45.0),
]
START, STOP, STEP = "2026-11-14 00:00", "2026-12-14 00:00", "3 h"


def wrap(d):
    return (d + 180.0) % 360.0 - 180.0


def main():
    out = []
    print("%-28s %-6s %5s %12s %12s" % ("point", "body", "n", "max|dEl| deg", "max|dAz| deg"))
    for name, lon, lat in POINTS:
        for body in ("sun", "earth"):
            rows = horizons.azel(body, lon, lat, 0.0, START, STOP, STEP)
            d_el, d_az = [], []
            for jd, az_h, el_h in rows:
                et = spice_ref.jd_utc_to_et(jd)
                az_s, el_s, _ = spice_ref.azel(body.upper(), et, lat, lon)
                d_el.append(el_s - el_h)
                # Azimuth is ill defined near the zenith; weight by cos(elevation).
                d_az.append(wrap(az_s - az_h) * np.cos(np.radians(el_h)))
            m_el, m_az = float(np.max(np.abs(d_el))), float(np.max(np.abs(d_az)))
            print("%-28s %-6s %5d %12.5f %12.5f" % (name, body, len(rows), m_el, m_az))
            out.append({"point": name, "lon_e": lon, "lat": lat, "body": body, "n": len(rows),
                        "max_abs_d_elevation_deg": m_el, "max_abs_d_azimuth_on_sky_deg": m_az})
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "result_spice_vs_horizons.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"start": START, "stop": STOP, "step": STEP, "rows": out}, f, indent=1)
    print("saved", path)


if __name__ == "__main__":
    main()
