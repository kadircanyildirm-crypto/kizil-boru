# Lunar Landing Site Navigator

NASA Space Apps Challenge 2026, challenge "Lunar Landing Site Navigator".
Team Kızıl Börü.

Pick a place on the Moon and a landing date. The page shows where the Sun and
the Earth sit over the horizon of that place, how long sunlight and direct
contact with the Earth last, and what changes if the landing slips.

Everything runs in the browser. There is no server and no account.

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
- Save any scenario as CSV files.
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

Any static file server works.

```
python -m http.server 8137
```

Then open http://localhost:8137

Tests:

```
node --test tests/*.test.mjs
```

## Where the numbers come from

- `data/eph/` holds the positions of the Sun and the Earth as seen from the
  Moon, precomputed from the JPL DE440 ephemeris with NAIF SPICE
  (`pipeline/make_ephemeris.py`).
- `data/horizons/` holds terrain horizons computed from NASA LOLA elevation maps
  (`pipeline/make_horizons.py`).
- `src/engine/` is the calculation, `src/ui/` is the page.

Sources and licences are listed in `SOURCES.md`.

## Use of AI

This project was built with heavy AI assistance. `AI_USE.md` says exactly what
the AI did and what the team did.

## Licence

MIT. See `LICENSE`.
