"""Terrain the browser can load, so that any point the user picks within ten
degrees of the south pole gets a real horizon instead of a smooth Moon.

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

Three levels, all from the NASA LOLA south pole elevation models:
    tiles/   the full 80 m map cut into 256 x 256 pixel tiles; the page loads only
             the few tiles around the chosen point (the ground within NEAR_KM)
    mid.bin  480 m grid of the whole 80 S cap, for ground further away
    far.bin  960 m grid out to about 70 S, for the most distant ridges
plus relief.png, a shaded relief picture for the site picker, and manifest.json.

The script also measures what this costs: for our curated sites it rebuilds the
horizon the way the browser will and compares it with the horizon from the full
maps. The differences are written into the manifest.

Run:  python -I pipeline/make_browser_terrain.py <80 m map> <240 m map>
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

from terrain import PolarDem, horizon  # noqa: E402

ROOT = os.path.normpath(os.path.join(HERE, ".."))
OUT = os.path.join(ROOT, "data", "terrain")
TILE = 256
TILE_SCALE = 0.25
TILE_OFFSET = -7500.0
NEAR_KM = 12.0
MID_KM = 150.0
FAR_KM = 350.0


def block(z, k, how):
    n = (z.shape[0] // k) * k
    v = z[:n, :n].reshape(n // k, k, n // k, k)
    return v.mean(axis=(1, 3)) if how == "mean" else v.max(axis=(1, 3))


def coarse_dem(dem, half_m, k, how, name):
    px = int(round(half_m / dem.pixel_m))
    c = dem.z.shape[0] // 2
    z = dem.z[c - px:c + px, c - px:c + px]
    zb = block(z, k, how).astype(np.float32)
    return PolarDem(zb, -px * dem.pixel_m, px * dem.pixel_m, dem.pixel_m * k, -dem.pixel_m * k, name=name)


def near_only(fine, lat_deg, lon_deg, radius_m):
    """The fine map with everything further than radius_m from the site removed,
    which is what the browser has after loading the tiles around a point."""
    x, y = PolarDem.project(np.radians(lat_deg), np.radians(lon_deg))
    cols = (np.arange(fine.z.shape[1]) + 0.5) * fine.dx + fine.x0
    rows = (np.arange(fine.z.shape[0]) + 0.5) * fine.dy + fine.y0
    keep = (np.abs(cols - x) <= radius_m)[None, :] & (np.abs(rows - y) <= radius_m)[:, None]
    z = np.where(keep, fine.z, np.nan).astype(np.float32)
    return PolarDem(z, fine.x0, fine.y0, fine.dx, fine.dy, name="near")


def browser_like(fine, mid, far, lat, lon, mast):
    near = near_only(fine, lat, lon, (NEAR_KM + 1.0) * 1000.0)
    return horizon([near, mid, far], lat, lon, mast_m=mast, distances_m=sample_distances())


def sample_distances():
    """Where along each direction the browser reads the ground, in metres.
    The same three ranges are written into the manifest for the page to use."""
    return np.concatenate([
        np.arange(40.0, NEAR_KM * 1000.0, 80.0),
        np.arange(NEAR_KM * 1000.0, MID_KM * 1000.0, 240.0),
        np.arange(MID_KM * 1000.0, FAR_KM * 1000.0, 960.0),
    ])


def relief(dem, k):
    z = block(dem.z, k, "mean")
    px = dem.pixel_m * k
    gy, gx = np.gradient(z, px)
    az, alt = np.radians(315.0), np.radians(35.0)
    slope = np.arctan(4.0 * np.hypot(gx, gy))
    aspect = np.arctan2(gy, -gx)
    shade = np.clip(np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect), 0, 1)
    tone = (z - z.min()) / (z.max() - z.min())
    img = np.clip(255 * (0.25 + 0.6 * shade + 0.15 * tone), 0, 255).astype(np.uint8)
    return Image.fromarray(img, mode="L"), px


def main():
    fine = PolarDem.from_file(sys.argv[1])
    coarse = PolarDem.from_file(sys.argv[2])
    os.makedirs(os.path.join(OUT, "tiles"), exist_ok=True)

    with open(os.path.join(ROOT, "data", "sites.json"), encoding="utf-8") as f:
        sites = [s for s in json.load(f)["sites"] if s["lat"] < -70]
    truth = {s["id"]: horizon([fine, coarse], s["lat"], s["lon"], mast_m=2.0) for s in sites}

    best = None
    for how in ("mean", "max"):
        mid = coarse_dem(fine, 304000.0, 6, how, "mid")
        far = coarse_dem(coarse, 608640.0, 4, how, "far")
        errs = []
        for s in sites:
            got = browser_like(fine, mid, far, s["lat"], s["lon"], 2.0)
            d = got["horizon_deg"] - truth[s["id"]]["horizon_deg"]
            errs.append(d)
            print("  %-4s %-22s horizon error  mean %+.3f  rms %.3f  worst %.3f deg" % (
                how, s["id"], d.mean(), np.sqrt((d ** 2).mean()), np.abs(d).max()))
        allerr = np.concatenate(errs)
        rms = float(np.sqrt((allerr ** 2).mean()))
        p95 = float(np.percentile(np.abs(allerr), 95))
        print("%s: overall rms %.3f deg, 95%% of directions within %.3f deg, worst %.3f deg" % (
            how, rms, p95, float(np.abs(allerr).max())))
        if best is None or rms < best[0]:
            best = (rms, how, mid, far, p95, float(np.abs(allerr).max()))

    rms, how, mid, far, p95, worst = best
    for dem in (mid, far):
        np.round(dem.z).astype("<i2").tofile(os.path.join(OUT, dem.name + ".bin"))

    # Tiles of the full 80 m map, as unsigned 16 bit numbers in steps of a quarter
    # metre: height = value * 0.25 - 7500. Close to the observer half a metre of
    # rounding would already tilt the horizon, so whole metres are not enough here.
    # Pixels outside the map are stored as 65535.
    n = fine.z.shape[0]
    count = int(np.ceil(n / TILE))
    total = 0
    assert fine.z.min() > TILE_OFFSET and fine.z.max() < TILE_OFFSET + 65534 * TILE_SCALE
    for ty in range(count):
        for tx in range(count):
            tile = np.full((TILE, TILE), 65535, dtype="<u2")
            part = fine.z[ty * TILE:(ty + 1) * TILE, tx * TILE:(tx + 1) * TILE]
            tile[:part.shape[0], :part.shape[1]] = np.round((part - TILE_OFFSET) / TILE_SCALE).astype("<u2")
            path = os.path.join(OUT, "tiles", "%02d_%02d.bin" % (ty, tx))
            tile.tofile(path)
            total += os.path.getsize(path)

    img, relief_px = relief(fine, 10)
    img.save(os.path.join(OUT, "relief.png"), optimize=True)
    # A closer picture of the area around the pole: 240 m per pixel.
    half_px = 1140
    c = fine.z.shape[0] // 2
    inner = PolarDem(fine.z[c - half_px:c + half_px, c - half_px:c + half_px], -half_px * fine.pixel_m,
                     half_px * fine.pixel_m, fine.dx, fine.dy, name="inner")
    img2, relief2_px = relief(inner, 3)
    img2.save(os.path.join(OUT, "relief_pole.png"), optimize=True)
    manifest = {
        "what": "NASA LOLA south pole elevation models, cut and thinned for the browser",
        "source": "NASA Goddard PGDA, A New View of the Lunar South Pole from LOLA (Barker et al. 2023): "
                  "LDEM_80S_80MPP_ADJ.TIF and LDEM_60S_240MPP_ADJ.TIF",
        "projection": "south polar stereographic, x = rho sin(lon), y = rho cos(lon), "
                      "rho = 2 R tan((90 + lat) / 2), R = 1737400 m",
        "units": "heights above the 1737.4 km sphere, row 0 at the top (largest y). mid and far: int16 "
                 "metres, -32768 means no data. tiles: uint16, height = value * scale + offset",
        "tiles": {"folder": "tiles/", "name": "RR_CC.bin (row, column)", "tile_px": TILE, "count": count,
                  "pixel_m": fine.pixel_m, "x0": fine.x0, "y0": fine.y0, "map_px": n,
                  "dtype": "uint16 little endian", "scale": TILE_SCALE, "offset": TILE_OFFSET, "nodata": 65535},
        "mid": {"file": "mid.bin", "n": int(mid.z.shape[0]), "pixel_m": mid.pixel_m, "x0": mid.x0, "y0": mid.y0,
                "made_by": "6x6 block %s of the 80 m map" % how},
        "far": {"file": "far.bin", "n": int(far.z.shape[0]), "pixel_m": far.pixel_m, "x0": far.x0, "y0": far.y0,
                "made_by": "4x4 block %s of the 240 m map" % how},
        "relief": {"file": "relief.png", "n": img.size[0], "pixel_m": relief_px, "x0": fine.x0, "y0": fine.y0,
                   "note": "shaded relief for orientation, not real lighting"},
        "relief_pole": {"file": "relief_pole.png", "n": img2.size[0], "pixel_m": relief2_px, "x0": inner.x0,
                        "y0": inner.y0, "note": "shaded relief for orientation, not real lighting"},
        "use": {"near_km": NEAR_KM, "mid_km": MID_KM, "far_km": FAR_KM,
                "steps_m": {"near": [40.0, 80.0], "mid": 240.0, "far": 960.0}},
        "horizon_error_vs_full_maps_deg": {"rms": round(rms, 3), "p95": round(p95, 3), "worst": round(worst, 3),
                                           "sites": len(sites), "directions_per_site": 720},
    }
    with open(os.path.join(OUT, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=1)
    print("tiles", count * count, "files", total, "bytes")
    for name in ("mid.bin", "far.bin", "relief.png", "relief_pole.png"):
        print(name, os.path.getsize(os.path.join(OUT, name)), "bytes")
    print("chosen:", how, "| rms %.3f  p95 %.3f  worst %.3f deg" % (rms, p95, worst))


if __name__ == "__main__":
    main()
