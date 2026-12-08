# Position analyzer (backlog item 3) — design

> **Status:** phase 1 (engine) and phase 2 (Debrief Analyze buttons + the analyzer window) built 2026-12-08; phases 3–4 (setup by hand, imports) not started; phase 3 on hold until the friends' exported games come in. Open questions for Mario are in §10.

## 1. What it is

Set up a position from any game, whether one played in the app, at a club table or logged in the
Domino Tracker. Genín then shows, for every legal move:

- the **win rate** from the Master search, with the same grade bands the Debrief uses (good ≤ 5 /
  questionable ≤ 15 / mistake > 15 points of win rate behind the best);
- the **reason** in words (`StrategicExplainer`), and for a non-best move the dimension where the
  best one beats it (`contrastFactor`), as in the hand-end card's "Why?";
- **who holds what**: each hidden player's likely tiles and the numbers they're known to lack.

It answers "what should I have played there?" for positions that never happened in the app.

## 2. The key design decision: enter the hand's history, not just a snapshot

A snapshot (your tiles, the two ends and the score) is not enough for the engine. Everything that
makes Master and Genín strong comes from the **order of what happened**:

| What the engine reads | Where it comes from | Lost in a snapshot? |
|---|---|---|
| Who is out of a number (66% of the hand-reading, 0c) | each pass and the ends showing at that moment | **yes** |
| Suit signals: salida, leads, cuadrar, withheld doubles (0i) | who played which tile, onto which end, when | **yes** |
| How many tiles each player holds | count of each seat's plays | **yes** |
| Which tiles are still out | the board | no |

So a position is entered as a **move list**: who opened, then each play (seat, tile, end) or pass,
up to the turn to analyze. That's the same shape as Export my games
(`GameLogStore.MOVE_FIELDS`: seat, tile, end, leftEnd, rightEnd), so one format covers entry by
hand, positions taken from your own games, and later imports.

Doubles still out, the board ends and the tile counts all follow from the list. The user never
types them.

## 3. How it works (engine)

Nothing new in the AI. Built in phase 1 as `docs/js/coach/PositionAnalyzer.js`
(`analyzePosition(position, {iterations})`, plain data in and out, no DOM). The analyzer replays
the list through the pieces the table already uses:

1. **Rotate the table so the analyzed seat is seat 0.** `HandTracker` is built around seat 0
   (the person at the table), and Play with friends already works this way: you are always
   local seat 0. Teams survive the rotation (an odd seat moves to an even one, so the match score
   is swapped), and the results come back in the caller's seat numbers.
2. **Build the state.** `HandTracker.initHand(yourHand)`, four `PlayerView`s and a `SmartAI`,
   then for each entry `recordPlay` or `recordPass` plus `PlayerView.recordPlayObservation`. That's
   the same feed `main.js` gives them during a hand. Every entry is checked (turn order, fits an
   end, not already played, a pass only with nothing to play, no play a seat's own passes rule out,
   [6|6] on the first salida, hand not over) and a bad one throws a `PositionError` with a code
   and the move's index.
3. **The other three hands are `HiddenHand`s** (tile counts only), as in Play with friends. The
   first draft proposed one sampled deal as a placeholder; `HiddenHand` is better because nothing
   can mistake it for real tiles, and Play with friends' test (`genin.test.mjs`) already shows the
   search gives the same answers with it as with the whole table.
4. **Search.** `SmartAI._chooseMoveForGrading`: the Master pipeline with the coach reward
   (`'margin'`) at `ANALYZER_ITERATIONS` = 10,000 (never below the table's 2,000). That gives
   `ismctsStats` for every legal move.
5. **Explain.** Each move gets its win rate and visits, the Debrief's grade
   (`MatchHistory.gradePlay`, the Debrief's own rule, now exported), a reason (`briefPhrase`, kept
   as a phrase so it follows the language), the contrast with Genín's pick, and whether it closes
   the board. Then `getKnownFacts` and `getMostLikely` for each hidden seat: tile count, numbers
   it's out of, 3 most likely tiles.

**Audit: the search never reads the hidden hands (phase 1).** On Master's path through
`chooseMove`, the other seats' hands are read only for their size (`hands[p].size()`), which is
public. The ISMCTS root copies them but resamples every iteration (`cloneAndRandomize`). The two
places that read real pips are off that path: `analyzeHumanTurn`'s `closeOutcome` ("what closing
would have scored", ground truth by design) and a Monte Carlo fallback that Master doesn't use. The
analyzer calls neither.

**Tests** (`server/test/position-analyzer.test.mjs`, in `npm test`):
- *Same answer and grade as the Debrief.* In seeded self-play, at each of your decisions the
  analyzer, fed only your dealt hand and the moves so far, picks the move the table's grading
  search picks, with the same win rates, and grades your play exactly as the Debrief does. A
  3-match soak: 55 decisions, every grade represented, all identical.
- *Any seat.* Analyzing seat s equals analyzing the same hand relabeled so s is seat 0 (36
  positions in the soak).
- Export my games moves, a salida, a forced [6|6], a forced pass, and 23 move lists that can't
  happen, each refused with its code and index.

One thing the tests turned up: Genín's tile probabilities are a sampled estimate, cached per
position. So the same position can get slightly different win rates depending on whether that
estimate was already computed (at the table) or not (in the analyzer). That's search noise, not
different knowledge; the test clears the table's cache so both start alike.

## 4. Getting a position in

Three ways, in build order:

**A. From your own games (no typing).** The Debrief's Full Match timeline gets an
**Analyze** button on every move, yours and the AI's. It opens the analyzer at that turn, seen
from **the seat that moved**, with that seat's real hand and only what that seat could see then
(the other three hands stay unknown to the search). For your own moves that's your view during
play. For an AI seat's move it answers "was Genín's partner (or the opponent) right?": the hand
shown is theirs, which you didn't see while playing. That's fine after the hand, since the
Debrief already shows every hand. Saved Export my games matches open the same way: the export
has the dealt hands, so any seat can be analyzed.

**B. Set up by hand.** A setup screen:
- **Your tiles:** tap them on a 28-tile picker (same layout as the Quiz).
- **The play so far:** a "next move" bar showing whose turn it is, a tile picker that greys out
  what's on the board or in your hand, an L / R choice when a tile fits both ends, and **Pass**.
  Undo removes the last move. The board draws as it grows, using the table's fixed chain layout.
- **Score and target** (default 0–0 to 100), and whether it's the first hand (the [6|6] rule).
- Rules are checked as you go: a tile has to fit an end, and a pass has to be legal against
  everything entered so far. A pass you enter becomes a known void, so a later play
  that contradicts it is refused with the reason.

**C. Import (later).** Paste a Domino Tracker hand, or open an Export my games file. This needs
the Tracker's format; it can wait until A and B are in use.

## 5. Screen

- **Board and seats** as at the table: tile counts and the red pass chips by each seat.
- **Moves list,** best first: tile + end, win rate, grade chip (same colors as the Debrief), and a
  one-line reason. Tapping one expands the "Why?" contrast with the best move.
- **Who holds what:** for each other seat, the numbers they're out of and the 3 most likely tiles
  with chances. The Memory aids switch doesn't hide this panel, since reading hands is the point here.
- **Re-run** (more iterations) and **Step forward**: play the chosen move, enter what the next
  players did, and analyze again. That's how a whole hand gets reviewed.
- Glossary underlines and both languages, as elsewhere. Help gets a section and a
  "How do I analyze a position?" entry.

Entry point: a new **Analyze** item in the main menu (B), and the Analyze buttons in the Debrief (A).

## 6. What it doesn't do

- No ground truth in the search. It never uses the other three hands, even for a game played in the app
  (A gives it only the moving seat's hand and what that seat had seen).
- No Claude call. It's all local, like Genín at the table; the existing Claude analysis stays
  in the Debrief.
- Not in Play with friends during a match. A finished room's Debrief can use A later.

## 7. Cost

Measured in phase 1 (Node, Mac): one analysis takes about 55 ms at 2,000 iterations and
160–210 ms at 10,000. A phone is a few times slower, so about a second at 10,000. It runs behind a
"Genín is thinking" note (a Web Worker only if it blocks the page). The iteration count is an
option, not hard-coded.

Close moves stay close: when two moves' win rates are within the search noise, say they're about
equal rather than ranking them. Example from the timing run: a mid-hand position's top three
moves came out in a different order at 2,000 iterations than at 10,000, where they were within a
point of each other (55.7 / 54.8 / 54.8%).

## 8. Build plan

| Phase | What | Release |
|---|---|---|
| 1 ✅ | `PositionAnalyzer.js` (rotate → replay → search → explain), the hidden-hands audit and tests (same answer and grade as the Debrief; any seat alike) — done 2026-12-08 | none (under the hood) |
| 2 ✅ | Debrief **Analyze** buttons (entry A) + the analyzer screen — done 2026-12-08 (§8a) | minor |
| 3 | Setup by hand (entry B), main-menu item, Help | minor |
| 4 | Imports (entry C): Export my games file, Domino Tracker | patch/minor |

### 8a. Phase 2 as built

- **Analyze (🔍) on every tile played** in the Debrief's Full Match, yours and the AI seats', when
  that seat's dealt hand is known. Passes have no button. `coach/DebriefPosition.js` turns a
  Debrief move into the analyzer's position. The dealt hand comes from the kept deal, or, in Play
  with friends (which keeps only your deal), from the seat's plays plus the hands shown at the end.
  The people at the table are passed on, so Genín reads a person's withheld doubles as a person's.
- **The window** (`ui/AnalyzerUI.js`) opens over the Debrief and closes with ×, Escape or a tap
  outside, leaving the Debrief where it was. It shows:
  - whose seat it's seen from;
  - the open ends and that seat's tiles, with the played tile and Genín's pick marked;
  - every legal move, Genín's pick first, with its win rate, grade, reason, a "Played" tag and
    "Closes" for a cerrar (tap a move for the "Genín's pick: …" contrast);
  - who holds what for the other seats: tile count, numbers they're out of, 3 likely tiles.
  The search runs at 10,000 simulations behind a "Genín is simulating the hand…" note. **Run
  again** doubles that, up to 40,000. Forced moves say "only one tile fits".
- **About equal:** a move within 2 points of Genín's pick shows "≈ as good" instead of a grade.
- **When the grades disagree:** the Debrief graded your plays during the game at 2,000
  simulations. The window re-searches at 10,000, so a close call can come out one grade apart.
  When it does, the window says what the Debrief gave and why they differ, rather than hide it.
- English and Spanish; the glossary underlines work inside the window; checked at phone width.
- Tests: `server/test/debrief-analyze.test.mjs` (every tile of a real match opens from its seat,
  with the right tiles, ends and the played move listed; dealt hands rebuilt from the end of the
  hand; the window's elements and texts in both languages).
- Not yet: a Help section and the "How do I…?" entry (with phase 3, when the menu item comes).

Phase 2 before 3: it needs no entry UI, it's checkable against grades the Debrief already gave,
and it shows whether the screen is useful before the bigger setup work.

It also prepares **"Why did I lose?" (7)**: that's the analyzer run over every one of your
moves in a lost hand, ranked by how much win rate each gave up.

## 9. Decisions

- **Debrief moves by an AI seat** are analyzed from that seat, with its real hand (Mario, 2026-12-08).
- **Setup by hand takes the full history** (who opened, every play and pass up to the turn); no partial history for now (Mario, 2026-12-08).

## 10. Open questions for Mario

1. ~~Unknown starting hands at a real table~~ — decided: full history only (§9).
2. **Domino Tracker format:** is there an export or a share format today, or should the Tracker
   get one that matches `MOVE_FIELDS`?
3. **Teaching vs. answer:** show the best move at once, or first ask "what would you play?" and
   then reveal (like Quiz Me)? A setting, or one mode?
