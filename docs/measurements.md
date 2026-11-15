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
| Click a point near the pole, 20 m terrain, new area | 0.75 s |
| Click another point near the pole | 0.61 s |
| Check 25 landing spots around the target, 30 day mission | 3.5 s |
| The same near the pole, with 20 m terrain | 4.0 s |

The date slip chart (121 landing days) is recomputed inside every one of the
first three actions.

## Size

Computed from the files the page loads, 14 November 2026, after the margins and
the forgiveness map were added.

| What | Size |
|---|---|
| Program code (HTML, CSS, JavaScript) | 0.17 MB |
| Sun and Earth position tables | 1.05 MB |
| Site list, validation table, horizon of the default site | 0.05 MB |
| Relief pictures for the site picker | 1.06 MB |
| Forgiveness map, both regions | 1.54 MB |
| **First screen** | **3.87 MB** |
| Terrain grids, loaded once for the first terrain check (landing margin, a clicked point, the off-target check) | 6.42 MB |
| Each terrain tile around a point (usually 4 to 13 of them) | 0.13 MB |

With the default site, a polar ridge, the margin card checks the landing error
at once, so the full first visit downloads about 11 MB. A browser test on the
development laptop measured 10.7 MB. No third party library is loaded.

## How much of the challenge statement is covered

We split the "Objectives" and "Potential considerations" of the challenge
statement into 34 things that can be checked.

| | First count | Second count | Now |
|---|---|---|---|
| Done | 24 | 28 | 31 |
| Partly done | 6 | 5 | 2 |
| Not done | 4 | 1 | 1 |

Added since the first count: a future CLPS target (Reiner Gamma, IM-3), another
commercial mission (HAKUTO-R Mission 1), landing sites of other agencies
(Chandrayaan-3, SLIM, Chang'e 6), export of every scenario as CSV files, and a
section for non-specialists that explains, with measured numbers, how the south
pole differs from Earth and how steep ridges and deep craters create extreme
shadow.

Not done:

1. A 3D view of the surface.

Partly done (both are about layout, which the team is redesigning):

1. Showing the solar elevation angle prominently: it is on the Sun card, in small
   print.
2. Use as a teaching tool beyond the explainer section.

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
| "How much is the Sun up while the Earth is down?" (VIPER) | yes, as a number |
| Time to Sun shadow, time to loss of Earth (VIPER) | yes |
| Survive 50 hours in shadow (VIPER) | yes, preset |
| 85 and 150 hours of darkness (Lunar Surface Data Book) | yes, presets |
| Earth a degree or two above the horizon | yes, selectable |
| Height above the ground changes the answer | yes, selectable |
| Constraints looked at on a calendar, date by date | yes, the slip chart |
| Surface stays of about six days | yes, 6 and 10 day missions |

## Accuracy on the best lit ridges

Measured against Gläser et al. (NASA NTRS 20170007365), who list the best lit
points near the poles from a 20 m LOLA map, hourly from 2017 to 2037. We used
the same points, period and definitions, with NASA's newer 20 m map. Script:
`validation/compare_glaser.mjs`.

Two metres above the ground (Table 2 of the paper):

| Point | Average illumination, paper / ours | Sun visible, paper / ours | Longest shadow, paper / ours |
|---|---|---|---|
| Connecting ridge C1 | 88.0% / 87.8% | 92.1% / 92.1% | 112 h / 112 h |
| Connecting ridge C2 | 78.1% / 78.1% | 82.0% / 82.0% | 165 h / 164 h |
| Shackleton rim, most light | 85.5% / 85.3% | 89.4% / 89.4% | 66 h / 66 h |
| Shackleton rim, longest sight of the Sun | 82.1% / 80.8% | 89.8% / 87.5% | 65 h / 100 h |

At ground level (Table 1) our values are lower by 7 to 30 points. We traced
this to the first tens of metres around the observer: leaving out the ground
within 40 m brings two of the three ridges within 1 point and 5 hours of the
paper. No map resolves those metres, which is why the page works at 2 m by
default. With the 80 m map the page used before, a panel 2 m up on Shackleton's
rim got 62% instead of 84%: the coarse map put the observer 5 m below the crest.

## Terrain: what finer and wider maps changed

| Check | Before | After |
|---|---|---|
| Blue Ghost, daylight from touchdown to sunset (Firefly: 346 h) | 348.3 h, smooth Moon | 347.1 h with SLDEM2015 terrain; 346.6 h counting until half of the Sun is gone |
| Ground height read from the map, against LROC | not checked | Blue Ghost -3651.5 m (LROC -3650), SLIM -912.4 m (-912), Chang'e 6 -5256.2 m (-5256), Chandrayaan-3 529.3 m (532) |
| Ridge horizons, NASA 20 m map against its 10 m map | not measured | 0.09 deg rms, 95% of directions within 0.24 deg |
| Ridge results 2 m up, 20 m against 10 m map | not measured | sunlight changes by about 1 point, longest shadow by up to 19 hours |

The page's default range ("horizon off by 0.1 deg") is the measured 20 m to
10 m difference. The finer map does not bring us closer to the published
ridge values, because that study used a 20 m map too.

## The forgiveness map

| What | Value |
|---|---|
| Points | 102,400 around the pole, 25,600 on Mons Mouton, 250 m apart |
| Landing days per point | 365, from 1 December 2026 to 30 November 2027 |
| Computing time | 14 minutes and 3 minutes on 12 processor threads |
| Agreement with the page's own engine, 24 random cells | 96.6% of the 58 non-trivial values within 5 points, median difference 0; worst 15 points, on Mons Mouton, where the map uses the 20 m map and the browser the 80 m map |
| Around the pole, 14 day mission, 150 hour limit | the median spot survives on 13% of the landing days; the best spots on all of them |
| At the IM-2 Athena landing site, same mission, landing within 250 m | 35% of the landing days |

A 6 day mission cannot hold 150 hours of darkness, so that combination is met
everywhere; the page says so.

## Do the page's pictures and words agree?

The page draws one model several ways: the results table and the state cards from the timeline
(10 minute steps, interval edges refined to the second), the panorama and its plain sentences from
hourly paths. A check run inside the page (`validation/view_consistency_browser.mjs`) reads what
the page shows and compares it with the engine sampled every minute, with no edge refinement.

| What the page shows | Compared with | Tolerance |
|---|---|---|
| Sunlight and Earth in view, share of the mission | share of one minute samples | 0.6 points |
| Longest darkness, longest without the Earth | longest run of one minute samples | the shown rounding plus 2 min |
| Next sunset or sunrise, Earthset or Earthrise (cards) | first change in the samples | 2 min in the mission, 11 min after it |
| Panorama sentences: the day the Sun or the Earth goes behind the hills, and for how long | first change and the run after it | same UTC day; 1.5 h |

Eight sites (three ridges near the pole, Mons Mouton, Odysseus, Chandrayaan-3, Apollo 17, Blue Ghost)
and five landings (four 30 day missions over a year, one 14 day mission landing at 23:30 UTC):
**40 scenarios, 336 checks, 336 agree.** Two first runs of the check itself were wrong and were
fixed, not the page: it read a scenario before the page had switched to it, and it looked 120
days ahead where the page looks 120 days past the end of the mission (where the next change at
Shackleton's rim after 25 Aug 2027 is the Earth covering part of the Sun on 12 Jan 2028, the
partial lunar eclipse of that night). Result: `validation/result_view_consistency.json`.

## Are the pictures drawn where the numbers say?

A second check run in the page (`validation/picture_check_browser.mjs`) recomputes the scene with
the engine and looks at the pixels the page drew. Eight sites, four landings a year apart, 32
scenarios, 130 checks, **130 agree**:

| Picture | What is checked | Result |
|---|---|---|
| Panorama | the Sun's disc is bright where the engine puts the Sun | 14 of 14 |
| Panorama | the Earth is drawn at its true size where the engine puts it | 19 of 19 |
| Panorama | the horizon rim lies within the heights the horizon takes across each pixel column | 1,745 of 1,810 directions (96%); the rest are under labels, markers or the paths |
| Timeline | each column of the Sun row has the colour of that column's share of sunlight | 3,829 of 3,832 columns |
| Timeline | each column of the Earth row has the colour of that column's share of Earth in view | 3,831 of 3,832 columns |
| Forgiveness map | the value read out under the pointer equals the stored value of that 250 m cell | 150 of 150 cells |

The first runs failed on four wrong assumptions of the check, each traced to the pixels: ground can
be darker than sky towards the Sun (the hills show their shadowed side there), day lines in the
timeline sit at UTC midnight rather than whole days after landing, a hidden Earth is a ring up to
40 px wide, and the Sun's and the Earth's paths can cross the horizon rim. Result:
`validation/result_picture_check.json`.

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
