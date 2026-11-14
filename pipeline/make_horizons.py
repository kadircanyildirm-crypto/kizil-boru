"""Compute the terrain horizon of every south polar site in data/sites.json.

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

Input maps (NASA Goddard PGDA, product 90, LOLA south pole elevation models):
    LDEM_80S_80MPP_ADJ.TIF   80 m per pixel, from 80 S to the pole
    LDEM_60S_240MPP_ADJ.TIF  240 m per pixel, from 60 S to the pole
The fine map is used wherever it has data, the coarse one beyond it.

Output: data/horizons/<site id>.json and data/horizons/index.json.

Run (the two map paths are arguments, the maps are never executed or imported):
    python -I pipeline/make_horizons.py <80 m map> <240 m map>
"""
import datetime
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import numpy as np  # noqa: E402

from terrain import PolarDem, horizon  # noqa: E402

ROOT = os.path.normpath(os.path.join(HERE, ".."))
OUT = os.path.join(ROOT, "data", "horizons")
MAST_M = 2.0
# Extra observer heights, so the page can show what a taller mast buys.
MASTS_M = [0.0, 2.0, 10.0]
# Sites north of this latitude are outside the coarse map's useful range.
LAT_LIMIT = -70.0


def main():
    fine_path, coarse_path = sys.argv[1], sys.argv[2]
    fine = PolarDem.from_file(fine_path)
    coarse = PolarDem.from_file(coarse_path)
    print("fine  ", fine.name, fine.z.shape, "pixel", fine.pixel_m, "m")
    print("coarse", coarse.name, coarse.z.shape, "pixel", coarse.pixel_m, "m")
    with open(os.path.join(ROOT, "data", "sites.json"), encoding="utf-8") as f:
        sites = json.load(f)["sites"]
    os.makedirs(OUT, exist_ok=True)
    index = {}
    for s in sites:
        if s["lat"] > LAT_LIMIT:
            continue
        by_mast = {m: horizon([fine, coarse], s["lat"], s["lon"], mast_m=m) for m in MASTS_M}
        res = by_mast[MAST_M]
        hz = res["horizon_deg"]
        doc = {
            "id": s["id"],
            "lat": s["lat"],
            "lon": s["lon"],
            "ground_m": round(res["ground_m"], 1),
            "mast_m": MAST_M,
            "az_step_deg": res["az_step_deg"],
            "horizon_deg": [round(float(v), 4) for v in hz],
            "horizon_dist_km": [round(float(v), 2) for v in res["horizon_dist_km"]],
            "masts": {("%g" % m): [round(float(v), 4) for v in by_mast[m]["horizon_deg"]] for m in MASTS_M},
            "dem": [fine.name, coarse.name],
            "samples_without_data": res["samples_without_data"],
            "samples_total": res["samples_total"],
            "made": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        }
        name = s["id"] + ".json"
        with open(os.path.join(OUT, name), "w", encoding="utf-8") as f:
            json.dump(doc, f, separators=(",", ":"))
        index[s["id"]] = name
        far = float(np.max(res["horizon_dist_km"]))
        print("%-22s ground %8.1f m  horizon %6.2f to %5.2f deg  farthest ridge %5.1f km  no data %.2f%%" % (
            s["id"], res["ground_m"], hz.min(), hz.max(), far,
            100.0 * res["samples_without_data"] / res["samples_total"]))
    with open(os.path.join(OUT, "index.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, indent=1)
    print("wrote", len(index), "horizons to", OUT)


if __name__ == "__main__":
    main()
