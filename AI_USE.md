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

The team is two people: Kadir Can Yıldırım, the team owner, and Mina Yırtıcı.

**The idea.** The question at the centre of the project is Kadir's. Reading NASA reports and
research papers on lunar polar lighting and landing sites, he came to ask what happens to a
lander when the landing itself moves: a few days late, or a few hundred metres off target.
The team built the project around that one question and gave it its name, Forgiving Ground.

**Direction of the work: Kadir Can Yıldırım.** Kadir led the project and directed the software
work from start to finish. He decided what the tool must answer and what each part must show,
went through the running page after every round of changes, and sent back whatever was wrong
or unclear until it was right. The AI wrote the code; he decided what stayed. He also kept the
repository, one change to a commit.

**Design: Mina Yırtıcı.** Mina was the team's decision-maker for design. She reviewed the
interface as someone seeing it for the first time, and her judgement settled its final look.
The larger headings and labels of the day by day panel and of the checks page, for example,
come from her review.

**Decisions that were ours.**

- The question, the name and the scope: one question answered well rather than many features.
- Which of the AI's proposals to build and which to leave out.
- The shape of the page: an overview for everyone, the tool, and a page of checks, instead of
  one long page.
- How the page looks and reads: the sunrise sky, the map and the panorama side by side,
  shorter texts.
- What the project must not claim: nothing is called a first, no place is called continuously
  sunlit, and the limits of the tool are written on the page.
- The slides: seven plain slides, after looking at the decks of past winners.

**How we checked the AI's work.**

- A rule set before the start: every number is produced again during the hackathon and
  compared with an independent source, and every statement taken from a source is read at
  that source. The validation table on the page is the result.
- By hand: we used the tool site by site and date by date and reported what looked wrong,
  from charts that were hard to read to a page that froze. Each report was traced to its
  cause and fixed.
- We asked for proof that the pictures and the words on the page agree with the numbers
  behind them. Two checks came out of that (`validation/view_consistency_browser.mjs` and
  `validation/picture_check_browser.mjs`): 336 of 336 and 130 of 130.
- We asked whether NASA already has such a tool, and had the answer checked against NASA's
  own pages before anything was written about what is different here.
- A review of the page and the slides as a judge would do it, against the challenge
  statement. The weaknesses it found were fixed before submission.

**In one line.** The team asked the question, set the direction and judged the results. The
AI did the writing and the arithmetic, and every file says so.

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
