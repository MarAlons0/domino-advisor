# Domino Coach — Backlog
_Last updated: 2026-12-11 (v1.29.0: Named AI players)_

> Deep specs (stats schemas, AI/ML experiments, UX details) live in [docs/DESIGN.md](docs/DESIGN.md).

## 🔴 High

## 🟡 Medium
- [ ] **AI enhancements (0)** — validate any weight/strategy change with the A/B tournament harness. See [docs/DESIGN.md](docs/DESIGN.md). `[feature]`
- [ ] 🚧 **Matar la salida (0l)** — the leader's opponents cover the leader's salida number unless one of four exceptions applies; built behind `SmartAI.killSalida` (off), but against personas it cost the opponents 2.6 points of the hands the persona's team opened (CI −4.9 to −0.3), self-play neutral. `[feature]`
  - Personas who push their salida harder (`suitLoyalty=0.6`) gave the same cost (−2.3 ± 2.4). Next: personas who lead only from length, a narrower rule (first turn only, chosen double salidas), and real game logs. See [docs/DESIGN.md](docs/DESIGN.md).
  - Real games (domino-tracker, 410 hands): the leading team wins 59.2% between equal teams (95% interval 53.7–63.7%), the same as Master self-play (58.6%), so the simulator isn't missing the value of leading.
- [ ] **Team-contextual play inference (0b)** — infer partner/opponent hands from play to sharpen advice. See [docs/DESIGN.md](docs/DESIGN.md). `[feature]`
- [ ] **Design of experiments for scoring weights (0d)** — structured tuning of AI scoring weights. See [docs/DESIGN.md](docs/DESIGN.md). `[feature]`
- [ ] 🚧 **Position analyzer (3)** — analyze a board position for the best plays. `[feature]`
  - Phase 1 done (2026-12-08, no release): `docs/js/coach/PositionAnalyzer.js` analyzes any seat's turn from its dealt hand and the move list, with the same pick, win rates and grade as the Debrief (tests in `server/test/position-analyzer.test.mjs`). Phase 2 done (2026-12-08, shipped in v1.28.0): 🔍 Analyze on every tile played in the Debrief's Full Match opens the analyzer window from that seat. Next: phase 3, setup by hand from the main menu, plus Help.
  - Design in [docs/POSITION_ANALYZER.md](docs/POSITION_ANALYZER.md): positions are entered as the hand's move list (passes and signals drive the hand-reading), analyzed with the Master grading search; Debrief "Analyze" buttons first (an AI seat's move from that seat, with its real hand), then setup by hand, then imports. Three open questions in §10.
- [ ] 🚧 **Hybrid AI: learn from human play** — keep Master's search and heuristics and feed them how real people play: fit the test harness's personas to real players, then a small human-move model the search uses for people's seats (Master plans against how people play; Genín accounts for a human partner). Data: friends' Export my games files, kept privately outside the repo. See [docs/HUMAN_DATA.md](docs/HUMAN_DATA.md). `[feature]`
  - Step 1 done (2026-12-09): `tools/human-data/build.js` replays every file into one row per decision (768 so far, 504 with a choice) and reports habit rates against Genín. Next: more players' files; then replace the persona placeholders, then the human-move model (needs a few thousand decisions).
- [ ] **Commercial version of 7 Fichas** — I want to assess whether it would be a good idea to launch a version of 7 Fichas in the App Store.  How can we assess the potential and what needs to be true. How does it compare to existing apps `[idea]`
  - First assessment done (2026-12-10), kept privately outside the repo. Next: measure interest on the web, then test willingness to pay, then a TestFlight beta.

## 🟢 Low / Nice to have
- [ ] **Cross-device record extras (P3)** — a QR code for the sync link, a "new code" option, deleting records nobody has synced for 2 years, and keeping several open tabs in step (`storage` event). See [docs/CROSS_DEVICE_STATS.md](docs/CROSS_DEVICE_STATS.md). `[feature]`
- [ ] **Harness/production parity for master settings** — make `setupMatch` apply the same per-difficulty configuration that main.js does in real play (currently master gets `randomizeTolerance = 5` in production but 0 in the harness). The v1.2.0 → v1.2.1 freeze bug would have been caught by self-play if this parity existed. `[chore]`
  - Note (2026-10-28): `randomizeTolerance` has no effect at Master — the ISMCTS pick is scored 1e6, so the 5-point band only contains it. The parity gap doesn't change play today; see the side finding in the 0h section of [docs/DESIGN.md](docs/DESIGN.md).
- [ ] **Suit-consistency vs. opportunistic play** — when both your signaled suit and another value are playable on the open ends, is it better to stay in suit (preserving the signal your partner is reading) or take the locally-optimal move? Example: you opened `[3|3]` and played `[3|0]` (signal: 3s). Later the ends show 1 and 3; you have a 3-tile but also several 1-tiles. Play the 3 to stay consistent, or the 1 to keep your hand flexible? `[idea]`
  - Hypothesis test: add a `suitConsistencyBonus` flag to SmartAI that boosts moves matching the player's signaledSuits, A/B at 500 matches. If neutral → consistency is already adequately captured by `partnerSupport` + `ownSuitProtection`. If positive → there's a real signal-coordination value we're under-weighting.
  - Alternative angle: instrument human play traces (from Mario's own matches) and correlate suit-consistency rate within a hand with hand-level win rate. Self-coaching data.
- [ ] **Explore DNN-driven AI** — investigate a neural net to replace/augment the rule-based scorer once the rule system's ceiling is in sight. `[idea]`
  - Decided 2026-12-09 (Mario): not a full network for now, since the training data doesn't exist. The path is the hybrid above (search + heuristics enriched by human data, [docs/HUMAN_DATA.md](docs/HUMAN_DATA.md)).
  - Key challenge: corpus of quality play-by-play training data. Harness produces AI-vs-AI cheaply; strong human play is harder to source.
  - Precedent: [HowardDunn/Jamaican-Style-Dominoes-AI-Neural-Network](https://github.com/HowardDunn/Jamaican-Style-Dominoes-AI-Neural-Network) — 4-layer MLP + RL self-play, partnership variant. Cautionary: their metrics files show win rates 13–24% in 4-player games (random = 25%); the NN never clearly outperformed naive play. Useful as architecture reference, not as a result to match.
- [ ] **Configurable AI strategy weights (1)** — expose strategy weights as settings. `[feature]`
- [ ] **Game save / replay (4)** — persist and replay past games. `[feature]`
- [ ] **"Why did I lose?" analysis (7)** — post-game explanation of the loss. `[feature]`
- [ ] **Bonus scoring / regional variants (8)** — support regional scoring rules. `[feature]`
- [ ] **AI personalities (UX-C)** — distinct play styles per AI opponent. `[feature]`
- [ ] **Play with friends stats on the rooms server** — the visit counter (v1.26.2) shows rooms entered (`friends/create`, `friends/join`), not whether games were played. The rooms Worker sees the whole game, so it could keep daily totals: rooms created, matches started, people vs Genín seats, hands played, matches finished vs rooms abandoned. `[feature]`
  - Where to see them: the admin screen behind the existing admin PIN (like Suggestions), or sent on to the Project Dashboard.
  - My own test rooms need leaving out, e.g. the app passes the `usage.me` mark when it creates a room.
  - Needs a `domino-rooms` deploy (a small counting Durable Object or storage in `GameRoom`); no change to how games play.

## ✅ Shipped
_Full history in [CHANGELOG.md](CHANGELOG.md). Notable:_
- [x] **Named AI players (UX-B)** — names as a memory aid: the letter follows the order of play (Abel after you, Beto your partner, Carla before you) and the form gives the level (Abelito / Abel / Don Abel); same names for everyone in a room — v1.29.0
- [x] **Play with friends: tap Pass yourself; names keep their colour** — the room waits for your Pass tap (older apps still get passed for), and whose turn it is shows as bold + underline in the seat's colour instead of yellow — v1.28.2
- [x] **Real table vs. the app** — `tools/table-vs-app.js` puts people's app games (Export my games files, kept privately outside the repo) next to the club's Domino Tracker games, with 95% intervals: points per hand, hands per game, leading-team edge, zapatos, margins, and each person's app vs. table results. First run (2026-12-09, 19 app matches): no difference shows yet (no release)
- [x] **Export my games opens the share sheet on phones** — on a phone or tablet the file goes straight to Messages, Mail or WhatsApp instead of Downloads; computers still download it — v1.28.1
- [x] **Re-run the max-cerrado harness numbers** — with the match-ending hands counted, the maxima moved: rigged cooperative 92 → 99, rigged random 85 → 98 (4–5 pips short of the exhaustive 103, not 11), natural 74 adversarial / 82 cooperative (was 78 / 75). [docs/MAX_CERRADO.md](docs/MAX_CERRADO.md) §7 and the white paper (text, tables, Figures 2–3) updated (no release)
- [x] **Chat in Multiplayer Games** — type a message (up to 100 characters) at the bottom of the 😀 menu or in the Room window; it pops up by your seat and goes in the game log, and the room keeps the last 20 lines across reloads — v1.27.0
- [x] **Play with friends in the visit counter** — the first visit to each room shows in the Project Dashboard's Top pages as `friends/create` or `friends/join` (with the name from a personal link); reloads stay ordinary visits, and no extra hit is sent — v1.26.2
- [x] **Debrief notes follow the language** — Genín's move notes in Your Plays and Full Match read in the language picked when the Debrief is shown (they stayed in the one used during play), and the Debrief redraws at once on a language switch — v1.26.1
- [x] **Glossary tooltips (9)** — the table's words (salida, puntas, cuadrar, darle pase, firme, ahorcado, tranque, cerrado, capicú, zapato) get a dotted underline in Genín's advice, the hand card, Debrief and Stats; tap for a definition, in English and Spanish, plus Help → Glossary — v1.26.0
- [x] **"You" in the game log; friends window language** — "You play / You pass / You have the double-six" (was "You plays…"; Spanish "Juegas", "Pasas"…), and Play with friends redraws at once on a language switch — v1.25.1
- [x] **How-to Hints for Users** — step-by-step tips (amber numbered badge + short tip with Got it; the 💡 switch turns them all off or back on; on for new players), a "?" on Quiz Me, Stats and the end-of-hand/match cards, and one remembered **Memory aids** switch for the tile tint and pass marks (off for players who have already played) — v1.25.0
- [x] **Pass indicators on UI (5)** — the numbers each player passed on stay by their seat as red chips until the hand ends (before, a "Pass" badge flashed for 4 s and the pass was only in the log) — v1.24.0
- [x] **Weekly Usage Statistics** — one hit per page load to the Project Dashboard's shared counter, which shows each week's visits by people other than me (who, device, browser, day and hour); personal links `?f=<name>`, `?me=1` or Settings → "Don't count my visits on this device" for my own browsers — v1.23.0
- [x] **Round ? buttons on phones** — the help buttons were tall ovals on narrow screens; round again, with a 44 px tap area — v1.22.4
- [x] **Retry a file the server fails to send** — the service worker retries a 5xx or a failed request twice, and the page reloads once if the app still didn't start (a 503 right after the v1.22.2 deploy left it blank) — v1.22.3
- [x] **Help for one record across devices** — Help section "Play on more than one device" (linking, the iPhone/iPad Home Screen catch, what combines, streaks, reset/unlink/delete, privacy), with a "How do I…?" question and a **?** on Your devices — v1.22.2
- [x] **No broken first load after an update** — when a slow connection delays the new version past 30 s, the page now still reloads once if the app never started — v1.22.1
- [x] **Consolidated record across devices** — Stats → Your devices links devices with a sync code or share link (no accounts) so they keep one record: stats, badges and Your signals; joining adds a device's stats and a reset applies to all. Stored in a `StatsRecord` Durable Object on the `domino-rooms` Worker; design and test results in [docs/CROSS_DEVICE_STATS.md](docs/CROSS_DEVICE_STATS.md) — v1.22.0
- [x] **Export my games** — Stats → Export my games downloads every move of your finished single-player matches (hands dealt, plays and passes with the board ends, Genín's pick, hand results), kept on the device only; `tools/human-games.js` reads an export for the numbers the matar-la-salida work (0l) and the personas need — v1.21.0
- [x] **Suggestion emails through Brevo** — SendGrid has no free tier any more; Brevo first, SendGrid as fallback — v1.20.1
- [x] **Suggestions** — 💬 button to send an idea or report a bug (💡 Idea / 🐞 Bug, message, optional name), emailed to the organizers and saved for an admin inbox with Mark done / Reopen (Settings, admin PIN); Help section and "How do I…?" entry; en/es. Stored in a SQLite Durable Object on the `domino-rooms` Worker — v1.20.0
- [x] **Scale the search's exploration to the reward (0j)** — Master's search assumed win/lose results, so at most match scores it explored two to three times more widely than works best; the exploration now follows how much a hand can move the match odds: Master 52.2% vs the previous version over 8,000 matches (CI 51.1–53.3); Genín unchanged — v1.19.0
- [x] **Genín praised the forced opening [6|6]** — the hand-end card skips forced plays (one legal move); asking Genín on the forced opening says there's nothing to decide — v1.18.1
- [x] **Read a withheld double (0i)** — a player who plays another tile onto V while V|V is still out holds V|V half as often as chance says; the AI now lowers that chance (never to zero), and for a person not at all when their partner is on V, or is out of V and ahead: Master 53.1% vs the previous version (CI 51.0–55.3), hand-reading Brier −0.0012 — v1.18.0
- [x] **Show the player their style profile** — Stats → Your signals: how readable your leads, new numbers and cuadrars are compared with Master, with likely ranges — v1.17.0
- [x] **Avoided-end signal never fires** — fixed so it can fire, then measured: honest (players hold 80% of the expected tiles in the suit they avoid) but repeated avoidances over-count, so it makes hand-reading slightly worse (Brier +0.0002) and is worth ~0.0001 at best; kept off as `SmartAI.avoidSignal = false` (play unchanged, no release). Harness `--signal-ablation`, `--avoid-signal`, `scale-TYPE-S` variants. See [docs/DESIGN.md](docs/DESIGN.md).
- [x] **Learn the human's style of play and adapt to it (0h)** — phase 1 built and tested on persona seasons: personas' signals are less honest than Master's and the learner finds it, but reading their tiles doesn't improve (Brier −0.00003) and win rate doesn't move (−0.7 ± 5.1); not used in play, phase 2 shelved (no release). See [docs/DESIGN.md](docs/DESIGN.md).
- [x] **Trust the suit signals more** — the AI samples hidden hands with the suit affinities cubed: Master 54.1% vs the previous version (CI 51.9–56.3), hand-reading Brier 0.2061 → 0.2038 — v1.16.0
- [x] **Quantify tile-probability predictions at scale (0c)** — phases 1–2: passes do 66% of the hand-reading, tile counts 14%, suit signals 16%, joint sampling 4%, calibration ~0; the signals are under-trusted (the drift Platt corrects comes from them); harness `--prob-layers` (no release). Phase 3 splits optional. See [docs/DESIGN.md](docs/DESIGN.md).
- [x] **Determinization distribution A/B (0g.5)** — affinity-weighted sampling stays: worth ~+2 points vs flat/uniform (47.9%, CI 45.8–50.1) and 12% of the hand-reading gain; harness variant `flat-sampling` (no release). See [docs/DESIGN.md](docs/DESIGN.md).
- [x] **Reset stats** — two-tap reset at the bottom of Stats; badges kept, "Counting since" date shown — v1.15.0
- [x] **Match-score-aware ISMCTS reward (0g.3b)** — Master judges each hand by the chance of winning the match from the score it leaves (safe at match point, gambles when far behind); 56.0% (CI 53.8–58.2) vs the v1.3.0 reward; Genín unchanged — v1.14.0
- [x] **Help index** — "How do I…?" question index that jumps to the answer, "?" buttons that open Help at the right section, and the missing / wrong Help content fixed (cerrado scoring, grades, table moments, debrief) — v1.13.0
- [x] **Multiplayer game** — play with friends, 2–4 people on their own devices, partners or opponents, AI in empty seats, on Cloudflare's free plan ([design](docs/MULTIPLAYER.md)): rooms, invite link, secret hands, reconnect (v1.10.0); Genín for each player (v1.11.0); everyone-taps rematch, quick reactions, optional turn timer — v1.12.0
- [x] **Genín in multiplayer (part 2)** — advice, hand-end card and debrief at a multiplayer table, from each player's own information; coaching kept across a reload — v1.11.0
- [x] **Fix mixed old/new files on the first visit after an update** — the app reloads itself once when a new version takes over (raw `mp.*` labels and an old version chip seen in Safari) — v1.10.1
- [x] **Grade plays by simulated win rate at Master** — good ≤ 5 / questionable ≤ 15 / mistake > 15 points of win rate (static fallback under 30 visits), 2,000-iteration grading search, shown advice as the reference — v1.9.0
- [x] **Visual effects for key moments (UX-A)** — capicú (gold), cerrado (locked puntas + banner), team-colored slam; zapato / comeback (50+) on the match-end screen — v1.8.0
- [x] **Tile slam effect (UX-E)** — slam on any [6|6] and on every domino (built earlier; team-colored glow added in v1.8.0)
- [x] **Streamlined post-game feedback (UX-0)** — lessons-first Overview (patterns, top-3 moments with mini board, forced moves excluded) — v1.6.0; one-timeline Full Match, hand-by-hand recap, Spanish fixes — v1.7.0
- [x] **Player stats, achievements & badges (STATS-1)** — lifetime stats page, 12 badges with toasts, `StorageService` — v1.0.3; final-hand recording + cerrado stat labels fixed — v1.5.1
- [x] **Score-gap mano feedback explains why + how** — the "Why?" detail now gives the strategic principle (factor contrast: the dimension where the recommended tile most out-scores the one played) plus the ISMCTS win-rate comparison at Master, replacing the misleading static "N points more" number — v1.5.0
- [x] **Mano-level feedback (per-hand coaching)** — compact Genín card at hand-end: outcome+verdict with expandable "Why?"; local/rule-based; process-first cerrar coaching (inferable pip edge from observed fallas vs ground-truth outcome) — v1.4.0
- [x] **Pure ISMCTS with margin-aware reward at Master (0g.3 + 0g.4)** — P2–P4 priorities skipped at master (searched in-tree) + pip-margin reward shaping; 58.8% (CI 54.5–63.1%) vs the v1.2.x hybrid — v1.3.0
- [x] **ISMCTS informed rollouts (0g.2) — tested, washed** — decisive-move and ε-greedy pip-shed rollout policies both ~50% in 500-match A/Bs; default stays random, variants kept in harness. Disconfirms the rollout-noise hypothesis for the 1000≈5000-iteration plateau — v1.2.7
- [x] **ISMCTS determinization real-hand leak fix (0g.1)** — backtracking sampler backstop; 2.06% of determinizations were searching with perfect information — v1.2.6
- [x] **Maximum cerrado pip haul — theoretical + simulation** — analysis + `--max-cerrado` / `--cooperative-losers` / `--max-disparity-deals` harness modes. Empirical max ≈ 92 under rigged deal, ≈ 78 under natural deals; theoretical ceiling 97. See [docs/MAX_CERRADO.md](docs/MAX_CERRADO.md).
- [x] **ISMCTS visit distribution exposed in debug mode** — v1.2.5
- [x] **Structured Claude analysis with per-hand recap + glossary + Markdown rendering** — v1.2.4
- [x] **Claude analysis prompt rework + Sonnet 4.6** — v1.2.3
- [x] **Genín advice uses the master pipeline (priorities + ISMCTS)** — v1.2.2
- [x] **Fix Master freeze when ISMCTS bump meets rand5** — v1.2.1
- [x] **Information Set MCTS at Master level (0f)** — v1.2.0
- [x] **Cuadrar pip-advantage threshold** — v1.1.2
- [x] **Calibration recalibration for tile probabilities (0e)** — v1.1.1
- [x] **AI thinking indicator (UX-D)** — v1.0.1
- [x] **PWA (installable app)** — v1.0.0
- [x] **Fixed chain position (stable tile layout, UX-X)** — v0.4.6
- [x] **AI tournament harness & A/B testing framework**
