"""Put the 20 m horizons of the listed polar sites into data/horizons, which the
page reads.

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

Order of the terrain steps:
    1. pipeline/make_horizons.py        80 m and 240 m maps, every polar site
    2. pipeline/make_horizons_fine.py   20 m map near the site, the best lit ridges
    3. pipeline/merge_fine_horizons.py  this file

Before overwriting, the 80 m horizons are copied to tests/fixtures/horizons80/,
because the browser terrain test compares the page's 80 m path with them.

Run:  python -I pipeline/merge_fine_horizons.py
"""
import datetime
import json
import os
import shutil

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
CACHE = os.path.join(ROOT, "validation", "cache")
HZ = os.path.join(ROOT, "data", "horizons")
FIX = os.path.join(ROOT, "tests", "fixtures", "horizons80")


def main():
    os.makedirs(FIX, exist_ok=True)
    with open(os.path.join(HZ, "index.json"), encoding="utf-8") as f:
        index = json.load(f)
    for sid, name in index.items():
        src = os.path.join(HZ, name)
        with open(src, encoding="utf-8") as f:
            current = json.load(f)
        if "LDEM_80S_20MPP" not in " ".join(current.get("dem", [])):
            shutil.copyfile(src, os.path.join(FIX, name))
        fine_path = os.path.join(CACHE, "fine_%s.json" % sid)
        if not os.path.exists(fine_path):
            continue
        with open(fine_path, encoding="utf-8") as f:
            fine = json.load(f)
        c = fine["centre"]
        doc = {
            "id": sid,
            "lat": fine["lat"],
            "lon": fine["lon"],
            "ground_m": c["0"]["ground_m"],
            "mast_m": 2.0,
            "az_step_deg": fine["az_step_deg"],
            "horizon_deg": c["2"]["horizon_deg"],
            "horizon_dist_km": c["2"]["horizon_dist_km"],
            "masts": {m: c[m]["horizon_deg"] for m in ("0", "2", "10")},
            "dem": fine["maps"],
            "resolution_note": "20 m LOLA map within 15 km of the site, 80 m to 150 km, 240 m beyond",
            "made": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        }
        with open(src, "w", encoding="utf-8") as f:
            json.dump(doc, f, separators=(",", ":"))
        print("%-22s now from the 20 m map (ground %.1f m)" % (sid, doc["ground_m"]))
    print("80 m copies kept in", FIX)


if __name__ == "__main__":
    main()
