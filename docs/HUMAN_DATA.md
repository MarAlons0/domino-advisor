# Human play data — the hybrid AI

> **Status:** started 2026-12-09. Built: the private data folder, the dataset builder and the
> first report (`tools/human-data/`). Next: enough decisions to read the habits, then the
> human-move model (§4, step 3).

## 1. Why

Tuning the AI's heuristics is levelling off. A fully learned AI (a deep network trained on
games) would need millions of human decisions, and they don't exist. The middle path, the
**hybrid**: keep Master's search (ISMCTS) and the heuristics, and feed them what real people do.
The search assumes today that every seat plays like the AI. At a real table, and in Play with
friends, some seats are people, and people play differently: they open from their longest suit,
play doubles early, play the heaviest tile, miss close calls. Data from real games tells the
search, the test harness and the coach how.

## 2. The data

**Source:** Stats → *Export my games* (format 1, `GameLogStore`): every move of a person's
finished matches against the AI, the four dealt hands, and on the person's own plays Genín's pick
and the Debrief's grade. Friends send the file from the share sheet (v1.28.1).

**Where it lives:** `~/Documents/7fichas-data/`, **never in this repo** (the repo is public, and
friends were told the data is anonymous and only goes where they send it):

```
7fichas-data/
  mario/*.json              Mario's exports, one per device
  friends/friend-NN.json    one per friend, numbered by arrival, no names
  people.json               private: file → the person's Domino Tracker name
  README.md                 what each file is
  derived/                  built by the tools below; rebuild any time
    decisions.jsonl         one row per human decision
    summary.json            counts and habit rates
```

A new file: copy it into `friends/` as the next number, add a README line, run the builder.
Exports overlap (each holds everything a device keeps), so a match seen twice counts once (its
ID is its save time plus a hash of the deal, as in `tools/human-games.js`).

Only matches of one person against three Master seats are used for now: the person's partner
and opponents then play the same way in every match.

## 3. The decision dataset

`node tools/human-data/build.js [DATA_DIR]` replays every hand with the app's own engine
(`PositionAnalyzer.replayPosition`: the same rules, hand-reading and signal tracking as at the
table, from the person's seat, the other hands unknown) and writes one row per decision of the
person (a turn with at least one legal move; passes aren't decisions, forced moves are kept and
flagged). Row format (version 1):

| Field | What |
|---|---|
| `v`, `person`, `file`, `match`, `appVersion`, `date` | where it came from (`person` is `mario` or `friend-NN`) |
| `hand`, `move`, `turn` | hand number, index of the move in the hand, the person's nth turn in it |
| `isFirstHand`, `salida`, `forced` | first hand of the match ([6\|6] rule), the person leads, only one legal move |
| `scoreBefore` | [person's team, opponents] before the hand |
| `ends` | [left, right] showing, or null on the salida |
| `tiles` | the person's tiles at that turn |
| `counts` | tiles held by each seat (0 = the person, 2 = partner) |
| `lacks` | per seat 1–3, numbers it's known to be out of (from passes) |
| `signaled` | the suit each seat is signalling, as SmartAI reads it (salida, first new number, cuadrar) |
| `legal` | every legal move: `tile`, `end`, `pips`, `double`, `closes` (cerrar), `exposes` (number it leaves showing) |
| `played`, `genin`, `grade`, `asked` | the move made, Genín's pick, the Debrief's grade, whether the person had asked Genín first (from the export) |
| `habits` | for each persona habit whose situation applies: `x` (the played move is the habit's move) and `geninX` (Genín's pick is) |
| `outcome` | the hand's result for the person's team: `won`, `points`, `reason` |

## 4. How the data gets used (in the order the data supports it)

1. **Fit the personas** (`tools/personas.js`). The test harness's human-like opponents run on a
   placeholder population (DESIGN.md 0h). Each habit fires in a situation with strength w. From
   the data: in that situation, how often the person played the habit's move (`x`), and how
   often Genín would have (`geninX`, the brain's own rate q). If the habit takes over with
   probability w and otherwise the brain decides, P(x) = w + (1 − w)·q, so
   **w = (P(x) − q) / (1 − q)** when people do it more than Genín, and **w = −(1 − P(x)/q)**
   when less. *(Approximation: the persona's habits get their chance in order, and its brain is
   noisy; both are ignored here. Good enough to replace guesses; a fit by simulation can come
   later.)* Needs about 100 situations per habit for a ±0.1 read; noise (how often people
   leave Genín's pick) is read from the grades.
2. **Priors for reading a person.** `SignalProfile` learns each player's signal honesty on their
   own device, starting from Master's values. The population's values are a better start.
3. **The human-move model (the hybrid proper).** A small model, not a deep network: each legal
   move gets a score from a handful of traits (the persona habits plus how far it is below
   Genín's pick), turned into probabilities (a softmax, i.e. multinomial logit), fitted to the
   moves people made. Then the search simulates a person's seat with it instead of with the AI's
   own play, so Master plans against how people play, and Genín's advice accounts for what your
   human partner is likely to do. Needs a few thousand decisions; validated by A/B in the
   harness against personas, then against people.
4. **Check the coach.** Whether a "questionable" move loses what the grade says, from real
   hands' outcomes.

## 5. Build plan

| Step | What | Data needed |
|---|---|---|
| 1 ✅ | Private folder, builder (`tools/human-data/build.js`, `lib.js`), row format, summary report, tests (`server/test/human-data.test.mjs`) — 2026-12-09 | any |
| 2 | Habit rates and w estimates in the report (built with step 1) → replace the persona placeholders | ~100 situations per habit |
| 3 | Human-move model: fit, held-out check against Genín-only and persona baselines | a few thousand decisions |
| 4 | Model inside the search for human seats (Master, Genín, Play with friends AI seats), A/B | step 3 |
| 5 | Population priors for SignalProfile and withheld doubles | a few hundred hands per signal |

## 6. Privacy

- Files stay on Mario's Mac in the private folder; nothing under `docs/` or `server/` reads it.
- `person` is `mario` or `friend-NN`; names live only in `people.json`.
- Reports for the repo (DESIGN.md, CHANGELOG) quote totals and rates, never one friend's games.

## 7. First build (2026-12-09)

Mario's 2 files and one friend's, 19 matches against 3 Master: 768 decisions, 504 with a
choice (264 forced). Every hand replayed with no errors. Habit rates so far (people / Genín →
strength, 95% interval):

| Habit | Seen | People | Genín | Strength | Persona placeholder |
|---|---|---|---|---|---|
| leadLongest | 31 | 84% | 52% | +0.67 (+0.50 to +0.88) | +0.30 |
| close | 13 | 69% | 54% | +0.33 (0 to +0.75) | −0.10 |
| holdBack | 42 | 26% | 38% | −0.31 (−0.80 to +0.07) | 25% of players at 0.4–0.8 |
| partnerSupport | 123 | 74% | 67% | +0.22 (−0.01 to +0.43) | +0.20 |
| suitLoyalty | 123 | 51% | 56% | −0.09 (−0.24 to +0.13) | +0.20 |
| doublesEarly | 150 | 75% | 81% | −0.07 (−0.18 to +0.16) | +0.20 |
| heavyFirst | 482 | 46% | 48% | −0.03 (−0.11 to +0.05) | +0.15 |

Early read, two players only: people lead from their longest suit far more than Genín does (the
clearest habit so far), and don't play doubles, heavy tiles or their own suit more than Genín.
Three of the placeholders (`suitLoyalty`, `doublesEarly`, `heavyFirst`) look too high. Not acted
on until more players' files are in.
