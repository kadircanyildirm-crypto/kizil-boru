"""Small client for the JPL Horizons API (NASA/JPL). Used for validation and for
the reference tables shipped with the app.

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

It asks Horizons for the apparent azimuth and elevation of the Sun or the Earth
as seen from a point on the lunar surface, with no atmosphere ("AIRLESS").
Answers are cached on disk so the API is not queried twice for the same request.
"""
import hashlib
import os
import sys
import urllib.parse
import urllib.request

API = "https://ssd.jpl.nasa.gov/api/horizons.api"
CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cache")
TARGETS = {"sun": "10", "earth": "399"}


def raw_query(target, lon_e_deg, lat_deg, alt_km, start, stop, step):
    """Return the raw text answer of Horizons for one target and one site."""
    params = {
        "format": "text",
        "COMMAND": "'%s'" % TARGETS[target],
        "OBJ_DATA": "'NO'",
        "MAKE_EPHEM": "'YES'",
        "EPHEM_TYPE": "'OBSERVER'",
        "CENTER": "'coord@301'",
        "COORD_TYPE": "'GEODETIC'",
        "SITE_COORD": "'%.6f,%.6f,%.6f'" % (lon_e_deg, lat_deg, alt_km),
        "START_TIME": "'%s'" % start,
        "STOP_TIME": "'%s'" % stop,
        "STEP_SIZE": "'%s'" % step,
        "QUANTITIES": "'4'",
        "APPARENT": "'AIRLESS'",
        "ANG_FORMAT": "'DEG'",
        "CAL_FORMAT": "'JD'",
        "CSV_FORMAT": "'YES'",
        "EXTRA_PREC": "'YES'",
    }
    url = API + "?" + urllib.parse.urlencode(params)
    key = hashlib.sha1(url.encode("utf-8")).hexdigest()[:16]
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, "horizons_%s.txt" % key)
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return f.read()
    req = urllib.request.Request(url, headers={"User-Agent": "lunar-site-tool-validation/0.1"})
    with urllib.request.urlopen(req, timeout=60) as r:
        text = r.read().decode("utf-8", "replace")
    if "$$SOE" not in text:
        raise RuntimeError("Horizons returned no ephemeris:\n" + text[:1500])
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    return text


def parse_azel(text):
    """Return a list of (jd_utc, azimuth_deg, elevation_deg) from a Horizons answer."""
    body = text.split("$$SOE", 1)[1].split("$$EOE", 1)[0]
    rows = []
    for line in body.strip().splitlines():
        cells = [c.strip() for c in line.split(",")]
        nums = []
        for c in cells:
            try:
                nums.append(float(c))
            except ValueError:
                pass
        if len(nums) >= 3:
            rows.append((nums[0], nums[-2], nums[-1]))
    return rows


def azel(target, lon_e_deg, lat_deg, alt_km, start, stop, step):
    return parse_azel(raw_query(target, lon_e_deg, lat_deg, alt_km, start, stop, step))


if __name__ == "__main__":
    # Probe: print the header and the first rows so the format can be inspected.
    t = raw_query("sun", 0.0, -85.0, 0.0, "2026-11-14 00:00", "2026-11-14 03:00", "1 h")
    head = t.split("$$SOE", 1)[0]
    print(head[-2600:])
    for row in parse_azel(t):
        print("sun  ", row)
    for row in azel("earth", 0.0, -85.0, 0.0, "2026-11-14 00:00", "2026-11-14 03:00", "1 h"):
        print("earth", row)
