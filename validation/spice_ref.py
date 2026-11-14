"""Reference geometry with NAIF SPICE: where are the Sun and the Earth in the sky
of a point on the lunar surface?

Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

Frame: MOON_ME (mean Earth / polar axis), from the DE440 lunar orientation kernels.
Ephemeris: DE440 (short version). Corrections: light time and stellar aberration.
No atmosphere, so no refraction. The reference surface is a sphere of 1737.4 km,
the same one the LOLA elevation maps use.

Kernels are NASA NAIF generic kernels. Point SPICE_KERNELS at the folder that
holds them:
    naif0012.tls  pck00011.tpc  moon_pa_de440_200625.bpc
    moon_de440_250416.tf  de440s.bsp
"""
import datetime
import os

import numpy as np
import spiceypy as sp

R_MOON_KM = 1737.4
KERNELS = (
    "naif0012.tls",
    "pck00011.tpc",
    "moon_pa_de440_200625.bpc",
    "moon_de440_250416.tf",
    "de440s.bsp",
)
_loaded = False


def load_kernels():
    global _loaded
    if _loaded:
        return
    folder = os.environ.get("SPICE_KERNELS", "kernels")
    for name in KERNELS:
        sp.furnsh(os.path.join(folder, name))
    _loaded = True


def jd_utc_to_et(jd_utc):
    """Julian date (UTC) to SPICE ephemeris time."""
    load_kernels()
    t = datetime.datetime(1970, 1, 1) + datetime.timedelta(days=jd_utc - 2440587.5)
    return sp.str2et(t.strftime("%Y-%m-%dT%H:%M:%S.%f"))


def site_axes(lat_deg, lon_e_deg):
    """Unit vectors up, east, north of a site, in the Moon body-fixed frame."""
    la, lo = np.radians(lat_deg), np.radians(lon_e_deg)
    up = np.array([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)])
    east = np.array([-np.sin(lo), np.cos(lo), 0.0])
    north = np.array([-np.sin(la) * np.cos(lo), -np.sin(la) * np.sin(lo), np.cos(la)])
    return up, east, north


def azel(target, et, lat_deg, lon_e_deg, alt_km=0.0):
    """Azimuth (from north through east) and elevation of SUN or EARTH, degrees,
    plus the distance in km, as seen from the site."""
    load_kernels()
    up, east, north = site_axes(lat_deg, lon_e_deg)
    site = (R_MOON_KM + alt_km) * up
    state, _ = sp.spkcpo(target, et, "MOON_ME", "OBSERVER", "LT+S", site, "MOON", "MOON_ME")
    d = np.array(state[:3])
    dist = float(np.linalg.norm(d))
    el = np.degrees(np.arcsin(d @ up / dist))
    az = np.degrees(np.arctan2(d @ east, d @ north)) % 360.0
    return float(az), float(el), dist
