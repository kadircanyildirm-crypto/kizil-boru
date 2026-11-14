"""Precompute where the Sun and the Earth are as seen from the Moon, so the
browser needs no ephemeris library.

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

Source: JPL DE440 planetary ephemeris and the DE440 lunar orientation, read with
NAIF SPICE. Output: positions of the Sun and the Earth relative to the centre of
the Moon, in the Moon-fixed MOON_ME frame (mean Earth / polar axis), in km,
corrected for light time and stellar aberration, every STEP_S seconds of UTC.

The app interpolates between samples with a 4 point cubic. This script measures
the interpolation error against SPICE at random instants and stores it in the
manifest, so the number shown to users is measured, not assumed.

Run:  SPICE_KERNELS=<folder> python pipeline/make_ephemeris.py
"""
import datetime
import json
import os
import sys

import numpy as np
import spiceypy as sp

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "validation"))
import spice_ref  # noqa: E402

STEP_S = 6 * 3600
RANGES = [(1968, 1973), (2020, 2041)]  # [first year, year after the last one)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "eph")
EPOCH = datetime.datetime(1970, 1, 1)


def unix_to_et(t_unix):
    t = EPOCH + datetime.timedelta(seconds=float(t_unix))
    return sp.str2et(t.strftime("%Y-%m-%dT%H:%M:%S.%f"))


def vectors(t_unix):
    et = unix_to_et(t_unix)
    sun, _ = sp.spkpos("SUN", et, "MOON_ME", "LT+S", "MOON")
    earth, _ = sp.spkpos("EARTH", et, "MOON_ME", "LT+S", "MOON")
    return np.concatenate([sun, earth])


def lagrange4(p0, p1, p2, p3, u):
    """Cubic through four equally spaced samples; u in [0, 1] between p1 and p2."""
    return (
        p0 * (-u * (u - 1) * (u - 2) / 6)
        + p1 * ((u + 1) * (u - 1) * (u - 2) / 2)
        + p2 * (-(u + 1) * u * (u - 2) / 2)
        + p3 * ((u + 1) * u * (u - 1) / 6)
    )


def angle_deg(a, b):
    c = np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b))
    return float(np.degrees(np.arccos(min(1.0, max(-1.0, c)))))


def main():
    spice_ref.load_kernels()
    os.makedirs(OUT, exist_ok=True)
    rng = np.random.default_rng(20261114)
    chunks = []
    worst = {"sun_deg": 0.0, "earth_deg": 0.0}
    for y0, y1 in RANGES:
        t0 = (datetime.datetime(y0, 1, 1) - EPOCH).total_seconds()
        t1 = (datetime.datetime(y1, 1, 1) - EPOCH).total_seconds()
        n = int((t1 - t0) // STEP_S) + 1
        table = np.empty((n, 6), dtype=np.float64)
        for k in range(n):
            table[k] = vectors(t0 + k * STEP_S)
        f32 = table.astype("<f4")
        name = "%d-%d.bin" % (y0, y1 - 1)
        f32.tofile(os.path.join(OUT, name))
        # Measure the error of "float32 table + cubic interpolation" against SPICE.
        for _ in range(4000):
            k = int(rng.integers(1, n - 2))
            u = float(rng.random())
            est = lagrange4(*[f32[k + j].astype(np.float64) for j in (-1, 0, 1, 2)], u)
            true = vectors(t0 + (k + u) * STEP_S)
            worst["sun_deg"] = max(worst["sun_deg"], angle_deg(est[:3], true[:3]))
            worst["earth_deg"] = max(worst["earth_deg"], angle_deg(est[3:], true[3:]))
        chunks.append({"file": name, "t0_unix": t0, "n": n,
                       "first": "%d-01-01T00:00:00Z" % y0, "last": "%d-01-01T00:00:00Z" % y1})
        print(name, n, "samples", os.path.getsize(os.path.join(OUT, name)), "bytes")
    manifest = {
        "what": "Sun and Earth positions relative to the Moon centre, Moon-fixed frame",
        "source": "JPL DE440 (de440s.bsp) and DE440 lunar orientation (moon_pa_de440_200625.bpc, "
                  "moon_de440_250416.tf), read with NAIF SPICE",
        "frame": "MOON_ME",
        "corrections": "light time and stellar aberration (LT+S), observer at Moon centre",
        "units": "km",
        "dtype": "float32 little endian",
        "columns": ["sun_x", "sun_y", "sun_z", "earth_x", "earth_y", "earth_z"],
        "step_s": STEP_S,
        "time_scale": "UTC, seconds since 1970-01-01 (leap seconds from naif0012.tls)",
        "interpolation": "4 point cubic (Lagrange)",
        "max_interpolation_error_deg": worst,
        "chunks": chunks,
    }
    with open(os.path.join(OUT, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=1)
    print("worst direction error after interpolation (deg):", worst)


if __name__ == "__main__":
    main()
