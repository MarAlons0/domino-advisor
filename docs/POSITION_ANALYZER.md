# Position analyzer (backlog item 3) — design

> **Status:** design draft, 2026-12-08. Nothing built yet. Open questions for Mario are in §10.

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

Nothing new in the AI. The analyzer replays the list through the pieces the table already uses:

1. **Build the state.** `HandTracker.initHand(yourHand)` and a `PlayerView` for your seat, then
   for each entry `recordPlay` or `recordPass` plus `PlayerView.recordPlayObservation`, which is
   the same feed `main.js` gives them during a hand. The chain is built with `Chain`.
2. **Fill the hidden hands with one sample.** `GameState.hands` needs tiles for the other three
   seats, and we don't know them. Take one deal from `PlayerView._sampleValidDeals(1)` so the
   sizes and known voids are right. The search resamples every iteration
   (`ISMCTSGameState.cloneAndRandomize`), so this placeholder doesn't steer the result.
3. **Search.** `SmartAI._chooseMoveForGrading` runs the Master pipeline with 2,000 iterations and
   the coach reward (`'margin'`). That gives `ismctsStats` for every legal move. For the analyzer,
   raise the budget to about 10,000 iterations, since the user waits for one answer rather than one
   per turn (see §7).
4. **Explain.** `scoreMove` + `StrategicExplainer` for each move; `PlayerView.getMostLikely` and
   `getKnownFacts` for the hand-reading panel.

**Must not read the placeholder hands as truth.** `analyzeHumanTurn` computes the cerrar result
from all four real hands (`closeOutcome`, "the coach sees all four hands"). The analyzer has to
skip that and any other static rule that reads `gameState.hands[other]`, or it would report the
random sample as fact. Step 1 of the build is an audit of `chooseMove`'s Master path for such
reads; a test runs the same position with two different placeholder samples and checks the
results agree within search noise.

A new `docs/js/coach/PositionAnalyzer.js` holds steps 1–4 and returns plain data, with no DOM,
so the harness and tests can call it too.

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

Master's search plays 1,000 iterations a turn; grading plays 2,000 (+~15 ms typical per play,
CHANGELOG 1.9.0). On that scale, about 10,000 iterations should take a second or two on a phone
(not measured yet). It runs in a `setTimeout` slice behind a "Genín is
thinking" note, or in a Web Worker if it blocks the page. **Measure first;** the iteration count is
a setting, not a hard-coded number.

Close moves stay close: when two moves' win rates are within the search noise (about 1–2 points at
10,000 iterations), say they're about equal rather than ranking them.

## 8. Build plan

| Phase | What | Release |
|---|---|---|
| 1 | `PositionAnalyzer.js` (replay → state → search → explain), the placeholder-hands audit and tests (same result for different placeholders; replaying a Debrief move gives the grade the Debrief gave) | none (under the hood) |
| 2 | Debrief **Analyze** buttons (entry A) + the analyzer screen | minor |
| 3 | Setup by hand (entry B), main-menu item, Help | minor |
| 4 | Imports (entry C): Export my games file, Domino Tracker | patch/minor |

Phase 2 before 3: it needs no entry UI, it's checkable against grades the Debrief already gave,
and it shows whether the screen is useful before the bigger setup work.

It also prepares **"Why did I lose?" (7)**: that's the analyzer run over every one of your
moves in a lost hand, ranked by how much win rate each gave up.

## 9. Decisions

- **Debrief moves by an AI seat** are analyzed from that seat, with its real hand (Mario, 2026-12-08).

## 10. Open questions for Mario

1. **Unknown starting hands at a real table.** At a club table you know your 7 tiles and the play,
   so the move list is enough. But should the setup also allow **"I don't know who opened / what
   was passed"** (a partial history), with the analysis warning that it reads less?
2. **Domino Tracker format:** is there an export or a share format today, or should the Tracker
   get one that matches `MOVE_FIELDS`?
3. **Teaching vs. answer:** show the best move at once, or first ask "what would you play?" and
   then reveal (like Quiz Me)? A setting, or one mode?
