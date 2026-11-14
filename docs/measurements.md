# Measurements

What we measured about this tool, as opposed to what we believe about it.
Taken on 14 November 2026. Accuracy checks are in the validation table on the
page and in `validation/`; this file covers speed, size and how much of the
challenge statement is covered.

## Speed

Measured in Chrome on the development laptop, page served from the same machine,
with the page's own timer. Each figure is the time from the click to the
numbers on screen having changed. Network time is not in these figures.

| Action | Time |
|---|---|
| Switch to another listed site (terrain horizon ready-made) | 0.26 s |
| Slip the landing by 7 days | 0.24 s |
| Change the mission length to one year | 0.16 s |
| Click a new point on the map, first time (loads the terrain grids) | 0.66 s |
| Click another point nearby | 0.39 s |
| Click a point far away (new terrain tiles) | 0.58 s |
| Check 25 landing spots around the target, 30 day mission | 3.5 s |

The date slip chart (121 landing days) is recomputed inside every one of the
first three actions.

## Size

| What | Size |
|---|---|
| Everything needed for the first screen | 1.83 MB |
| of which program code (HTML, CSS, JavaScript) | 0.11 MB |
| of which Sun and Earth position tables | 0.91 MB |
| of which the two relief pictures of the map | 0.76 MB |
| Extra on the first click on the map (two terrain grids) | 6.4 MB |
| Extra per terrain tile (one to four per point) | 0.13 MB |

No third party library is loaded.

## How much of the challenge statement is covered

We split the "Objectives" and "Potential considerations" of the challenge
statement into 34 things that can be checked.

| | Count |
|---|---|
| Done | 24 |
| Partly done | 6 |
| Not done | 4 |

Not done:

1. Future CLPS mission targets in the site list.
2. Targets of other commercial lunar missions in the site list.
3. Landing sites of other countries' lunar programmes in the site list.
4. A 3D view of the surface.

Partly done:

1. Serving educators and the public: the numbers are there, the wording is still
   an engineer's.
2. Showing the solar elevation angle prominently: it is on the Sun card, in small
   print.
3. Making the difference between lunar and terrestrial conditions apparent.
4. Representing steep slopes and deep craters: they shape the horizon, but the
   page does not point them out.
5. Supporting coordination between science and engineering teams: a scenario can
   be shared as a link, but nothing can be exported.
6. Use as a teaching tool.

Done, by objective: Apollo sites; custom coordinates; comparison of scenarios;
landing date and time; lunar days and seasons; Sun and Earth over the horizon;
time left before sunset and Earthset; solar elevation; duration of sunlight;
Earth visibility windows; a 2D map; other representations (panorama, timeline,
slip chart, off-target grid); animation; timeline; detail for planners.
Done, by consideration: ephemeris (precomputed, checked against JPL Horizons);
LOLA topography for the horizon; no atmosphere, no refraction; rapid scenario
comparison; time remaining shown; why small changes of place or date matter;
real topography (south polar cap); libration; reacting to schedule changes.

## Questions real planning documents ask

Taken from the NASA documents in `SOURCES.md`.

| Question or number in the document | In the tool |
|---|---|
| "How much is the Sun up while the Earth is down?" (VIPER) | partly: shown on the timeline, not as a number |
| Time to Sun shadow, time to loss of Earth (VIPER) | yes |
| Survive 50 hours in shadow (VIPER) | yes, preset |
| 85 and 150 hours of darkness (Lunar Surface Data Book) | yes, presets |
| Earth a degree or two above the horizon | yes, selectable |
| Height above the ground changes the answer | yes, selectable |
| Constraints looked at on a calendar, date by date | yes, the slip chart |
| Surface stays of about six days | no: the shortest mission length is 14 days |

## What we could not measure

Whether people find it useful. That needs people. A short test with a
non-specialist is planned; the tasks and the answer key are prepared and the
result will be added here.

Against the JPL Horizons System we can only count, not time: to get the Sun and
the Earth over the horizon of one lunar site from Horizons, eight settings have
to be made for each of the two bodies (target, observer body, site coordinates,
start, stop, step, the azimuth and elevation quantity, no atmosphere), the
rise and set times have to be read off a table by eye, and the horizon is a
smooth sphere without terrain.
