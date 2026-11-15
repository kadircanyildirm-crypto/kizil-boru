# Use of AI in this project

The 2026 NASA Space Apps guides call these tools "Super Intelligence (SI)". We use
the everyday word AI here. It means the same thing.

We used AI heavily, and we want that to be easy to see.

## Tool

- Claude (Anthropic), models Claude Opus 5.5 and Claude Fable 5.2, used through the Claude Code command
  line tool on the team owner's computer.

## What the AI did

- **Code.** Almost all source code in this repository was written by the AI during
  the hackathon (14 and 15 November 2026), under the team's direction. Every source
  file says so in its first lines. Git commits made with the AI carry a
  `Co-Authored-By: Claude` line.
- **Numerical checks.** The AI wrote and ran the scripts in `validation/` and the
  tests in `tests/`. They compare our numbers with the JPL Horizons System and with
  NAIF SPICE.
- **Reading and research.** Before the hackathon, as the study the rules allow
  (researching the topic and reviewing the challenge resources), the AI helped find
  and summarise NASA reports and papers on lunar polar lighting, direct-to-Earth
  communication and lander power. Those study notes are not in this repository. The
  sources we rely on are listed in `SOURCES.md`.
- **Learning exercises before the event.** Before the start we wrote small SPICE
  exercises with the AI to learn the geometry. None of that code is in this
  repository. Everything here was written after the hackathon began.
- **Text.** The AI drafted and edited the English text of this repository and of
  the project page, from the team's notes in Turkish.
- **Team logo.** The wolf logo on the first slide was made with an AI image tool before the
  hackathon. The picture carries an "AI-generated" mark on the slide. No other picture in the
  slides or on the page is AI-generated: they are screen captures of the tool and drawings of data.
- **Slides.** The seven slides (`slides.html`, `slides.pdf`) were laid out and worded by the AI
  from the team's directions.
- **Proposals for additions.** During the hackathon the AI suggested possible
  additions with their cost, among them the forgiveness map, the Mons Mouton
  region, the search for the best landing days, the survival limits taken from
  NASA documents and the checks against published studies. The team decided
  which ones to build. The idea of the project itself came from the team.

## What the team did

TO BE WRITTEN BY THE TEAM BEFORE SUBMISSION: where the idea came from, which
decisions were ours, how we checked the AI's work.

## Images, video and audio

- One AI-generated image is used: the team's wolf logo on the first slide (`slides/team-logo.jpg`).
  It was made with an AI image tool before the hackathon and carries a visible "AI-generated" mark.
- No other image is AI-generated. The pictures on the page and in the slides are screen captures of
  the tool and drawings of data; the ridge on the overview and on the first slide is the real
  horizon at Shackleton's rim from NASA LOLA terrain.
- No AI-generated video or audio is used.

## How to check our numbers yourself

- `python validation/compare_spice_horizons.py` compares our SPICE reference with
  the JPL Horizons System.
- `npm test` compares the browser engine with stored JPL Horizons answers and with
  an independent SPICE calculation.
