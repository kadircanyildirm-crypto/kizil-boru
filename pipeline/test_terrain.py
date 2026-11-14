"""Checks of pipeline/terrain.py on made-up maps with known answers.

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
Run:  python pipeline/test_terrain.py
"""
import numpy as np

from terrain import R_M, PolarDem, destination, horizon


def flat_dem(half_km=300.0, px=200.0):
    n = int(2 * half_km * 1000 / px)
    z = np.zeros((n, n), dtype=np.float32)
    return PolarDem(z, -half_km * 1000, half_km * 1000, px, -px), n


def test_projection_and_sampling():
    dem, n = flat_dem(half_km=100.0, px=100.0)
    # Make the map equal to its own x coordinate, then to its y coordinate.
    cols = (np.arange(n) + 0.5) * dem.dx + dem.x0
    rows = (np.arange(n) + 0.5) * dem.dy + dem.y0
    dem.z = np.tile(cols[None, :], (n, 1)).astype(np.float32)
    lat, lon = np.radians(-88.0), np.radians(90.0)  # 90 E must be on the +x axis
    rho = 2 * R_M * np.tan((np.pi / 2 + lat) / 2)
    assert abs(float(dem.sample(np.array(lat), np.array(lon))) - rho) < 1.0
    dem.z = np.tile(rows[:, None], (1, n)).astype(np.float32)
    lon = np.radians(0.0)  # longitude 0 must be on the +y axis
    assert abs(float(dem.sample(np.array(lat), np.array(lon))) - rho) < 1.0


def test_destination_roundtrip():
    lat, lon = np.radians(-85.0), np.radians(30.0)
    la2, lo2 = destination(lat, lon, np.radians(0.0), 0.01)  # due north
    assert abs(float(la2) - (lat + 0.01)) < 1e-12 and abs(float(lo2) - lon) < 1e-12
    la3, _ = destination(lat, lon, np.radians(180.0), 0.01)  # due south
    assert abs(float(la3) - (lat - 0.01)) < 1e-12


def test_smooth_moon_dip():
    dem, _ = flat_dem()
    out = horizon([dem], -87.0, 40.0, mast_m=2.0, n_az=72, near_km=20.0, far_km=40.0)
    dip = np.degrees(np.arccos(R_M / (R_M + 2.0)))
    assert abs(out["ground_m"]) < 1e-6
    assert np.all(np.abs(out["horizon_deg"] + dip) < 2e-3), (out["horizon_deg"].min(), out["horizon_deg"].max(), dip)


def test_single_peak():
    dem, n = flat_dem(half_km=300.0, px=200.0)
    site_lat, site_lon = np.radians(-87.0), np.radians(40.0)
    # Put a 3 km high, 4 km wide hill 60 km away in compass direction 70 degrees.
    th = 60000.0 / R_M
    la_p, lo_p = destination(site_lat, site_lon, np.radians(70.0), th)
    xp, yp = PolarDem.project(la_p, lo_p)
    cols = (np.arange(n) + 0.5) * dem.dx + dem.x0
    rows = (np.arange(n) + 0.5) * dem.dy + dem.y0
    xx, yy = np.meshgrid(cols, rows)
    dem.z = (3000.0 * np.exp(-((xx - xp) ** 2 + (yy - yp) ** 2) / (2 * 2000.0 ** 2))).astype(np.float32)
    out = horizon([dem], np.degrees(site_lat), np.degrees(site_lon), mast_m=2.0, n_az=720, near_km=100.0, far_km=200.0)
    k = int(round(70.0 / 0.5))
    r0, r1 = R_M + out["ground_m"] + 2.0, R_M + 3000.0
    expect = np.degrees(np.arctan2(r1 * np.cos(th) - r0, r1 * np.sin(th)))
    got = out["horizon_deg"][k]
    assert abs(got - expect) < 0.02, (got, expect)
    assert abs(out["horizon_dist_km"][k] - 60.0) < 1.5, out["horizon_dist_km"][k]
    # Away from the hill the horizon is the smooth Moon again.
    assert abs(out["horizon_deg"][int(250 / 0.5)] + np.degrees(np.arccos(R_M / (R_M + 2.0)))) < 5e-3


if __name__ == "__main__":
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print("ok ", name)
