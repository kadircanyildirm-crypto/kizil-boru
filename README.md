# Forgiving Ground

**If the landing slips, will your lander survive?**

NASA Space Apps Challenge 2026, challenge "Lunar Landing Site Navigator".
Team Kızıl Börü.

Pick a place near the Moon's south pole and a landing date. The page shows where
the Sun and the Earth sit over the real horizon of that place, how long sunlight
and direct contact with the Earth last, and how many days and metres the landing
can miss by before a lander that survives a given darkness fails.

Everything runs in the browser. There is no server and no account.

- The tool: https://kadircanyildirm-crypto.github.io/kizil-boru/
- The project in seven slides: https://kadircanyildirm-crypto.github.io/kizil-boru/slides.html
  (the same as a file: `slides.pdf`)

## Use it in three steps

The page has three parts, switched from the menu at the top.

1. **Overview.** The question, three numbers that show how close the page is to
   independent sources, and six facts on why landing near the south pole is
   hard, each measured with the page itself.
2. **The tool.**
   - Pick a place from the list, click anywhere on the forgiveness map, or type
     coordinates; then a landing date and a mission length.
   - Read the **margin** at the top: how many days early or late the landing can
     be, and how far off target, for a lander that survives 150 hours of
     darkness. Gold means the plan works, violet that it fails.
   - The **forgiveness map** colours each 250 m spot by how many landing days of
     a year a lander survives there: the brighter, the more forgiving.
   - The **horizon panorama** shows what a lander there would see turning once
     around, with the Sun and the Earth and their paths over 30 days, and says
     in plain words when each goes behind the hills. Press Play to watch it.
   - The tabs below hold the details: the mission day by day, other landing
     dates, landing spots around the target, and a comparison of scenarios.
   - **Copy link** passes on the scenario on screen.
3. **Checked against NASA.** Every check next to its source: JPL Horizons, NASA
   reports and maps, a published study of the polar ridges, and the times
   Firefly Aerospace published for Blue Ghost Mission 1.

## What you can do

- Choose a site from a list with sourced coordinates, or type your own.
- Choose a landing date and a mission length.
- See the whole horizon unrolled, with the path of the Sun and the Earth over
  the coming lunar day.
- Read the time left until sunset and until Earthset.
- See the mission day by day: Sun up, Earth in view, neither.
- Read the numbers a planner needs: longest darkness, longest time without the
  Earth, longest time with neither.
- Ask "what if the landing slips?" and see, for 120 landing days, which ones
  keep the vehicle alive for a survival limit you set.
- Read the margins of a plan: how many days the landing can slip and how far
  from the target it can end up before a vehicle with a given survival limit
  fails, and which of the date, the landing spot or the terrain map moves the
  answer most.
- Find the landing windows that work over the next twelve months.
- See how forgiving each spot near the south pole and on Mons Mouton is: on a
  250 m grid, the share of a year's landing days on which a lander survives, for
  survival limits taken from NASA documents and a landing accuracy you choose.
  NASA's Artemis site selection favours regions with reduced sensitivity to
  timing uncertainties (NASA NTRS 20250011660); this map shows that sensitivity
  spot by spot.
- Check how much the answer changes if the landing is a few hundred metres off.
- Save any scenario as CSV files, or copy a link to it.
- Compare scenarios side by side.

## How far to trust it

We checked the numbers against published ones. The page shows the table; the
scripts that make it are in `validation/`.

- Direction of the Sun and the Earth: 6,430 values against the JPL Horizons
  System, largest difference 0.0002 degrees.
- Sun angle at the Apollo landings against NASA SP-4029.
- The eclipse of 14 March 2025 at the Blue Ghost landing site against the times
  Firefly Aerospace published: within about one minute.
- Durations against an independent step by step SPICE calculation.
- The best lit ridges near the south pole against a published study (Gläser et
  al., NASA NTRS 20170007365): at three of four published points, two metres
  above the ground, within 0.2 points of sunlight and 1 hour of the longest
  shadow, over the same twenty years.
- Long-term sunlight and Earth visibility at 150 random points against NASA
  Goddard's polar illumination maps: middle difference 0.2 points.

What is not included: lander tilt, panel pointing, temperature, relay
satellites and ground station schedules. Terrain smaller than the pixels of the
elevation maps (20 m near the pole, 80 m elsewhere in the south polar cap) is
not included either; outside the south polar cap the horizon is a smooth Moon.

## Run it

The page is plain HTML, CSS and JavaScript modules: no build step, no library,
no account. It sends no data anywhere and sets no cookies; every file it loads
comes from this repository. Any static file server works.

```
python -m http.server 8137
```

Then open http://localhost:8137

Tests (Node.js 22 or newer):

```
node --test tests/*.test.mjs
python pipeline/test_terrain.py
```

## Where the numbers come from

- `data/eph/` holds the positions of the Sun and the Earth as seen from the
  Moon, precomputed from the JPL DE440 ephemeris with NAIF SPICE
  (`pipeline/make_ephemeris.py`).
- `data/horizons/` holds terrain horizons computed from NASA LOLA elevation maps
  (`pipeline/make_horizons.py`).
- `src/engine/` is the calculation, `src/ui/` is the page.

Sources and licences are listed in `SOURCES.md`. Measured speed, size and
coverage are in `docs/measurements.md`.

## Rebuild the data

Everything in `data/` can be made again from NASA data. Python 3.12 with the
packages in `requirements.txt`.

1. NAIF SPICE kernels into one folder, and `SPICE_KERNELS` pointing to it:
   `naif0012.tls`, `pck00011.tpc` (https://naif.jpl.nasa.gov/pub/naif/generic_kernels/lsk/
   and `/pck/`), `moon_pa_de440_200625.bpc` (`/pck/`), `moon_de440_250416.tf`
   (`/fk/satellites/`), `de440s.bsp` (`/spk/planets/`).
2. The LOLA south pole maps `LDEM_80S_80MPP_ADJ.TIF` and `LDEM_60S_240MPP_ADJ.TIF`
   from https://pgda.gsfc.nasa.gov/data/LOLA_20mpp/ into `raw/` (not committed).
   Other NASA maps (20 m, 10 m, 60 m, SLDEM2015, the illumination maps) are read
   over the network, only around the places needed.
3. In this order:

| Step | Command | Makes |
|---|---|---|
| Sun and Earth tables | `python pipeline/make_ephemeris.py` | `data/eph/` |
| Horizons, 80 m and 240 m maps | `python -I pipeline/make_horizons.py <80 m map> <240 m map>` | `data/horizons/` |
| Horizons, 20 m map near the ridges | `python -I pipeline/make_horizons_fine.py <80 m map> <240 m map>` then `python -I pipeline/merge_fine_horizons.py` | `data/horizons/` |
| Horizons outside the polar cap | `python -I pipeline/make_horizons_sldem.py <240 m map>` | `data/horizons/` |
| Terrain for the browser | `python -I pipeline/make_browser_terrain.py <80 m map> <240 m map>`, `python -I pipeline/make_inner_tiles.py`, `python -I pipeline/make_region_relief.py <80 m map>` | `data/terrain/` |
| Forgiveness map (about 17 minutes) | `python -I pipeline/make_forgiveness_map.py <80 m map> <240 m map>` | `data/forgiveness/` |
| Checks | the scripts in `validation/`, then `node validation/make_validation_table.mjs` | `data/validation.json` |

## Use of AI

This project was built with heavy AI assistance. `AI_USE.md` says exactly what
the AI did and what the team did.

## Licence

MIT. See `LICENSE`.
