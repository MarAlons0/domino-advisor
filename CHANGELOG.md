# Changelog

All notable changes to 7 Fichas are documented in this file.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.0.0/). Versioning: [SemVer](https://semver.org/) — see [VERSIONING.md](VERSIONING.md).

## [1.29.0] – 2026-12-11

### Added
- **Named AI players.** The computer players have names that work as a memory aid:
  - **The letter follows the order of play:** *A*bel plays right after you (Opp 1), *B*eto is your partner, *C*arla plays right before you (Opp 2).
  - **The form gives the level:** a kid's name for Beginner (Abelito, Betito, Carlita), the plain name for Experienced, Don/Doña for Master (Don Abel, Don Beto, Doña Carla).
  - The names show on the table, in the log, the hand-end cards, the Debrief, the analyzer, Genín's notes and the Quiz buttons. Settings shows who sits at each seat under each level; the colour legend still says Opp 1 / Partner / Opp 2.
  - In Play with friends, an AI seat's name goes by the room's seat, so everyone sees the same name (the fourth seat is Dalia, and the letters still run in the order of play around the table).
  - Help explains it (English and Spanish).

### Under the hood
- New `docs/js/models/aiNames.js` (`AI_NAMES`, `aiName(level, seat)`); single player sets `GameState.nameOverrides` from the saved levels, rooms add AI seats to the overrides in `_applyTableLabels`. `HandTracker` and `DebriefUI` now take names from `GameState.getPlayerName`. Tests in `server/test/ai-names.test.mjs`.

## [1.28.2] – 2026-12-10

### Fixed
- **Play with friends: you tap Pass yourself.** When no tile fits, the *Pass* button turns on and the room waits for you, as in single player, instead of passing for you. The help says so (English and Spanish).
- **Play with friends: names keep their colour on their turn.** Whose turn it is used to turn the name yellow (close to Opp 2's colour), so a person's long turn looked like their name changing colour. Now the name stays in its seat colour, bold and underlined.

### Under the hood
- The app says `tapsPass: true` in its hello; the room (`RoomEngine._runAI`) waits for those players' Pass and still passes for an older app, which has no Pass button in rooms. `RemoteGame.mustPass` / `pass` are live (a pass in flight blocks a double tap). New room test mixes both kinds of app; the remote-game, Genín and e2e bots tap Pass.

## [1.28.1] – 2026-12-08

### Changed
- **Export my games opens the share sheet on phones and tablets**, so the file can go straight to Messages, Mail or WhatsApp without finding it in Downloads first. Computers still download it. Cancelling the share sheet does nothing; if sharing isn't possible (some Android browsers don't share `.json` files), the file downloads as before.
- The hint under the button says so, and that the app never sends your games by itself (English and Spanish).

### Under the hood
- New `docs/js/ui/shareFile.js`: `shareOrDownload` uses `navigator.share` with the file when the main pointer is a touch screen (`(pointer: coarse)`) and `navigator.canShare` accepts it, otherwise the download link. `StatsUI._onExport` calls it straight from the tap. Tests in `server/test/share-file.test.mjs`.

## [1.28.0] – 2026-12-08

### Added
- **Analyze any move from the Debrief.** In *Full Match*, every tile played (yours, your partner's or an opponent's) has a 🔍 button. It opens the position analyzer at that moment, from that player's seat and with their real hand:
  - **The board and the hand** before the move, with the tile actually played marked.
  - **Every legal move** with its chance of winning, the coach's grade and the reason. The coach's pick comes first; moves within 2 points of it are marked *≈ as good*, and the tags *Played* and *Closes* show which one was played and which would close the game.
  - **Who holds what:** each other player's tile count, the numbers they're out of, and their most likely tiles.
  - **Run again** searches twice as long (10,000 → 20,000 → up to 40,000 runs) for a closer answer.
  - When the deeper search grades your move differently from the Debrief, a note says so.
  - In English and Spanish, and laid out for phones.

### Under the hood
- `docs/js/coach/PositionAnalyzer.js`: `analyzePosition(position)` rebuilds a hand from the seat, its dealt tiles and the move list, checks every move (22 kinds of bad input, each with its own error), and runs the Master grading search (the coach's own, 10,000 runs by default). The analyzed seat is turned to seat 0 and the hidden hands hold only counts, so the search can't see them. At the same run count it gives the same pick, win rates and grade as the Debrief.
- `docs/js/coach/DebriefPosition.js` turns a Debrief hand and move into that position; `docs/js/ui/AnalyzerUI.js` is the window. `MatchHistory.js` exports `gradePlay`, the Debrief's grading rule.
- Tests: `server/test/position-analyzer.test.mjs` (Debrief parity, relabeled seats, the Export format, bad input) and `server/test/debrief-analyze.test.mjs`.
- Design: [docs/POSITION_ANALYZER.md](docs/POSITION_ANALYZER.md). Next is phase 3, setting up a position by hand.

## [1.27.0] – 2026-12-06

### Added
- **Chat in Play with friends.** Type a message to the people at your table, up to 100 characters. There are two places to write:
  - **At the table:** the bottom of the 😀 menu (now *Reactions and chat*) has a message field. Type and press *Send* or Enter; the menu closes, and so does the phone keyboard, so the table shows again.
  - **In the Room window:** a chat under the seats, so you can talk while you wait for the host to start, or any time from *Room*.
- A message pops up by the sender's seat for 5 seconds (it wraps, like a speech bubble) and goes in the *Game Log* with their name. The Room window lists the room's last 20 messages, and they're still there after a reload or a dropped connection.
- Messages show exactly as typed, in whatever language people write. Only the field, the button and the empty-chat note follow the language picked.
- Help → *Play with friends* → **Reactions, chat and timer** explains it, and the Help index asks "Send a reaction or a message, or set a turn timer".

### Under the hood
- **Rooms server** (`server/src/RoomEngine.js`, needs a `domino-rooms` deploy before the app): a `chat {text}` message from anyone in the room, seated or not. The text is cleaned by `cleanChat`: control characters, zero-width spaces and text-direction overrides out (the joiner that builds 👨‍👩‍👧 stays), spaces collapsed, cut to 100 characters without splitting an emoji. One line per player every 0.7 s; faster ones are dropped. It goes to everyone as `chat {n, seat, name, text}`. The room keeps the last 20 lines (saved with the room) and sends them as `chatLog` to whoever connects. Rooms saved before this load with an empty chat.
- **App:** `MultiplayerSession` keeps the room's lines in order and skips numbers it already has, so a reconnect adds only what was missed. `chat(text)` sends only while connected, so a message typed while reconnecting stays in the field. New `docs/js/ui/ChatUI.js` runs both message fields and the Room window's list, which sits outside the part of the window that redraws on every room change, so typing isn't lost. The app waits 1 s between sends. Bubbles and log lines (`_showChat` in `main.js`) share `_seatBubble` with reactions. Names and messages are always shown as text, never as HTML.
- A browser still on an older version just ignores chat messages, so mixed versions at a table don't break.
- `docs/MULTIPLAYER.md`: chat in the protocol, the phases table and the file map, and no longer under "Not in v1".
- Tests: `room-engine.test.mjs` (cleaning, sending, the speed limit, a player without a seat, chat during a match with hands still secret, the last 20 lines on joining, reconnecting and reloading) and the new `chat.test.mjs` (the app's ordering and dedup, sending only while connected, the page's fields and limits, texts in both languages). 103 tests.
- Checked in the browser with two players (one on `127.0.0.1`, one on `localhost`) against the local rooms server:
  - Chatting in the Room window before the match, and a late joiner seeing the earlier lines.
  - Chatting from the 😀 menu during the match, with bubbles at the right seats and log lines on both screens.
  - A reload keeping all the lines without repeating them.
  - Markup shown as text, both languages, and the phone layout of the menu and the Room window.

## [1.26.2] – 2026-12-06

### Changed
- **The visit counter now shows Play with friends.** Creating or joining a room already loaded the page again, and that load was counted as an ordinary visit. Now, the first time a browser enters a room, that visit shows in the Project Dashboard's **Top pages** as `/domino-advisor/friends/create` or `/domino-advisor/friends/join`. A personal link (`?f=ana`) names who it was. A reload, or going back to the same room later, is still an ordinary visit. No extra hit is sent, so visit totals don't change, and nothing changes on screen. It counts rooms entered, not matches finished.

### Under the hood
- `docs/js/usage.js`: a page loaded with a valid `?room=CODE` (the app's own code rule) is reported with the friends path the first time this browser enters that room. The last 20 rooms are kept in `localStorage` (`usage.rooms`). LobbyUI marks the room it just created in `sessionStorage` (`usage.created`), and the counter uses the mark once. My own browsers (`?me=1` or the Settings switch) still send nothing and keep no rooms. The app's automatic reloads still aren't counted, and don't use up a room's first visit. Within protocol v1 of the dashboard's USAGE.md (one hit per page load); no change on the dashboard or the rooms server.
- `server/test/usage.test.mjs`: create, join, reloads, lowercase and invalid codes, `index.html` paths, personal links, the 20-room memory, my own browsers, the automatic reloads, and that the lobby's mark and the room code rule match the app's. 94 tests.
- Checked in the browser against the local rooms server: creating a room, then the real counter script on that page reports create, then an ordinary visit on a reload, and join for a friend.

## [1.26.1] – 2026-12-05

### Fixed
- **The Debrief's move notes follow the language you pick.** Genín's short notes ("Partner support", "Double with cover", "Only legal move", "La salida (doble 4)"…) stayed in the language in use when each move was made. Play in Spanish and open the Debrief in English, and Your Plays and Full Match still said "Genín coincide — Apoyo al compañero" and "Doble con tapa". They now read in the language picked when the Debrief is shown.
- **The Debrief redraws when you switch language while it's open.** Before, it kept the old language until you closed it and opened it again. It now changes at once and stays on the tab you were reading. A Claude analysis you already asked for stays as it is.
- When Genín agrees with a move his own note warns about ("Plays opponent's suit", "Ahorcado (risky double)"…), Your Plays says just "Genín agrees". That check now looks at the note itself, not its wording, so it also holds for a match played in the other language.
- Matches played before this version keep their notes as they were written.

### Under the hood
- `docs/js/i18n/phrase.js`: `phrase(key, …values)` keeps a translation key and its values (`{ i18n, args }`, plain JSON), and `say(p)` turns it into text in the current language. Values may be phrases themselves. The end-of-hand card already worked this way; `feedbackText.js` now uses the shared helper.
- SmartAI and StrategicExplainer save each note as a phrase next to its text (`reasoningI18n` with `reasoning`). Game and MatchHistory store it with each play (`actualReasoningI18n`) and with Genín's pick for yours (`aiRecommendation.reasoningI18n`). No change to how Genín plays, so the rooms server needs no redeploy.
- `server/test/move-notes.test.mjs`: phrases in English and Spanish, nested and after a JSON round trip; whole hands at Master and Beginner where every saved note is a phrase that reads exactly as its text, and in Spanish has a translation with every value filled in. 90 tests.
- Checked in the browser: a match played in Spanish and reviewed in English, and switching language with the Debrief open on Your Plays and on Full Match.

## [1.26.0] – 2026-12-05

### Added
- **Glossary tooltips.** The table's own words get a dotted underline the first time they show in a window: *salida, puntas, cuadrar, darle pase, firme, ahorcado, tranque, cerrar / cerrado, capicú, zapato*. Tap one (or hover it on a computer) for a one-line definition, with a **Glossary** link to Help. Tap anywhere else, or press Esc, to close it.
  - They're marked in Genín's advice, the end-of-hand card (and its **Why?**), the table moments, the Debrief (each tab on its own) and Stats. Never on buttons, links or fields, and not in Help.
  - Spanish too: firme, ahorcado and darle pase are Caribbean table talk not every Spanish speaker knows. The words are the same in both languages; the definitions follow the language picked.
  - Keyboard: each term can be focused; Enter or Space opens it, Esc closes it.
- **Help → Glossary**: every term with its definition, and a "How do I…?" entry, "What do salida, cuadrar, firme… mean?". Where Help already explained a term (salida, puntas, cerrado, capicú, zapato), the glossary uses the same wording; the others are adapted from Genín's explanations.

### Under the hood
- `docs/js/ui/GlossaryUI.js`: the terms are data (`TERMS`: id and the forms each takes, such as *cerró*, *cerraste*, *trancado*). The module finds them in the text already on the page, so no translation changed: a MutationObserver re-checks a window after it redraws, once per frame, and only the first shown occurrence of each term per window is marked. Whole words only, accents included (*cerró*, not *cerradura*), without lookbehind so older Safari still loads the module.
- `server/test/glossary.test.mjs`: every term has English and Spanish text; the forms, whole-word matching and positions; and every term really shows up in the app's own text outside Help. 87 tests.
- Checked in the browser in English and Spanish: Stats, Genín's advice, the end-of-hand card, every Debrief tab after a full match, the Glossary link into Help, tap outside, keyboard and hover.

## [1.25.1] – 2026-12-05

### Fixed
- **The game log and the end-of-hand card say "you" correctly.** Lines about you put "You" in front of the verb meant for the others: "You has the double-six and starts", "You plays [6|4]", "You passes". In Spanish they read "Tú juega", "Tú pasa", "¡Tú se va!", "Tú cerró el juego". They now read "You have the double-six and start", "You play", "You pass" ("Tienes el doble seis y comienzas", "Juegas", "Pasas", "¡Te vas!", "Cerraste el juego"). The other players' lines are unchanged.
- **Play with friends switches language while it's open.** The first window (your name, Create a room, Join) stayed in the old language until you closed and reopened it. It now redraws at once, keeping the name or code you were typing, and an error note under the buttons changes language too. The room view already did this; LobbyUI now handles the redraw for both views.

### Under the hood
- `docs/js/i18n/aboutPlayer.js`: `aboutPlayer(key, seat, …)` picks the version of a line for you (`YOU_KEYS`, e.g. `log.plays` → `log.youPlay`) or puts the player's name in. Seat 0 is always you, in a room too.
- `server/test/about-player.test.mjs`: each line about a player has a version for you in English and Spanish, taking the same values without the name, and the log reads right in both languages. 82 tests.

## [1.25.0] – 2026-12-05

### Added
- **Step-by-step tips.** New players get an amber numbered badge on the next thing to tap, with a short tip beside it and **Got it**. Modeled on Domino Tracker's tips (its v1.17.0), with only Got it in the bubble as in its v1.20.1: turning all tips off is the 💡's job. One tip shows at a time, only on the window in front, never over Help, Settings, Stats, Quiz Me or Suggestions. A tip goes away for good once you tap Got it or do what it says.
  - **At the table:** ① New Game → ① play a lit tile (or ① Pass when nothing fits) → ② Ask Genín → ① the **?** at the top, where Help is → ① the Memory aids switch → ① Quiz Me.
  - **End-of-hand card:** ① Why? → ② the card's **?** ("every window has one") → ③ Continue. That **?** tip shows once, on the first window with a **?** you meet (the card, or else the Debrief).
  - **End of match and Debrief:** ① Review Game, then ① the Debrief tabs.
  - **Play with friends:** ① Create a room or Join, then ① send the code, ② seats, ③ Start match.
  - **💡 in the header** turns all tips off or back on. Turning them on shows every tip again. Each device keeps its own setting. Tips start on for new players and off on a device that has already played, so regular players aren't interrupted.
  - Help → *Getting started* has a new **Step-by-Step Tips** section and a "How do I…?" entry.
- **More "?" buttons.** Quiz Me, Stats, and the end-of-hand and end-of-match cards now have the small **?** that opens Help at the right section (Quiz Me, Stats, Scoring).

### Changed
- **Memory aids: one switch for the table helpers.** "Show who played each tile" is now **Memory aids: who played each tile, and what each player passed on**. It turns on or off both the tile tint and the pass marks from v1.24.0. Off means playing from memory, as at a real table. Each device remembers it; before, the tint switch reset to off on every visit. It starts on for new players and off on a device that has already played, so the pass marks no longer show for experienced players unless they tick it. It isn't tied to AI strength, since that is set per seat, not for you. The "Pass" badge that flashes when someone passes still shows either way. Help → *Playing a Hand* and the *Track passes* tip explain it.
- **The header stacks below 720 px wide.** Between about 480 and 720 px the buttons, now one more with the 💡, ran into the title. They now sit under it, as on phones.

### Fixed
- **Quiz Me's counter** showed "Selected: {0} / {1} tiles" and never counted, since v0.3.0: the translation replaced the number spans. It now reads, for example, "Selected: 2 / 5 tiles", in both languages.

### Under the hood
- `docs/js/ui/TipsUI.js`: the tips are data (`TIPS`: window, step, the element pointed at, condition, prerequisites, what counts as doing it). They read the page, so no other module calls in: a MutationObserver re-checks after changes, coalesced to one check per frame. A capturing click listener learns a tip when you do what it says. Saved in `localStorage` (`7fichas_tips`). Memory aids are saved as `7fichas_memory_aids`.
- Tests: `server/test/tips.test.mjs` covers the starting rule, the order of tips and that every tip has English and Spanish text. A new check fails on any translation key written twice in one language: one did slip in during this work and silently showed the wrong Help entry. `pass-marks.test.mjs` covers the Memory aids starting rule. 80 tests.
- Checked in the browser at desktop and phone width, in English and Spanish: every tip in a real game (to the match end and Debrief) and in a real room on the local rooms server. Also checked the Memory aids switch with pass marks, its saved choice, and a brand-new player's defaults.

## [1.24.0] – 2026-12-05

### Added
- **Pass marks at the table.** When a player passes, the numbers they passed on (the two open ends) now stay by their seat as small red chips until the hand ends, so you don't have to remember them or look back through the log. Before, a "Pass" badge flashed for 4 seconds and then the pass was only in the Game Log. The badge still flashes; the chips stay.
  - Chips are in number order and add up through the hand: pass on 0 and 4, later on 6, and the seat shows `0 4 6`. A newly added number pops in briefly (no animation with reduced motion).
  - Placement: beside the name for the top and bottom seats (on the left, so the multiplayer turn timer keeps the right side), under the tiles for the side seats, wrapping onto a second row on phones. The name and tiles don't move when chips appear.
  - Shown for every seat, yours included: a pass is public, and your partner reads yours too.
  - They stay on through the hand-end card and clear when the next hand starts.
  - Hover or a screen reader gives the sentence: "Opponent 2 passed on 0, 4" / "You passed on 4, 5"; in Spanish "Oponente 2 se pasó a 0, 4" / "Te pasaste a 4, 5".
  - Help → Strategy → *Track passes* now points to them.
- Under the hood:
  - The marks are read from the hand's play history (`docs/js/ui/passMarks.js`, `passedNumbers`), not from pass events, so a reload or a multiplayer reconnect mid-hand shows the same marks.
  - Tests: `server/test/pass-marks.test.mjs` (in `npm test`) covers the helper and checks it against every pass the real engine reports through a full match. Checked in the browser at desktop and phone width, in both languages.

## [1.23.0] – 2026-12-03

### Added
- **A visit counter for the Project Dashboard.** Each page load sends one hit to the dashboard's shared usage counter (`project-dashboard`'s `USAGE.md`, protocol v1), so its weekly Usage section can show who other than Mario plays: people, visits, when, devices and browsers, and where visits came from. The hit carries the app (`domino-coach`), the page's path, a random id kept in the browser, the name from a personal link if there is one, and the referring site's host. No cookies; the counter keeps no IP address or User-Agent string. It only accepts hits from `https://maralons0.github.io`, so local and test copies are never counted.
  - **Personal links:** `…/domino-advisor/?f=ana` names that browser's visits "ana" from then on.
  - **Mario's own browsers:** open the app once with `?me=1` and that browser never sends again.
  - Both are kept in the browser and taken out of the address bar, so a copied link doesn't pass the name on. Anything else in the address stays, such as a `#sync=` share link.
  - A small line at the bottom of the page says so, in English and Spanish: "This page counts visits with a random ID kept in your browser, no cookies and no IP addresses kept." The random ID isn't a cookie, but it does the job of one, so the line names it.
  - **Settings → "Don't count my visits on this device"**, at the bottom under the suggestions inbox: the same as `?me=1`, for a browser where nothing can be typed in the address bar. An iPhone or iPad Home Screen app keeps its own storage, apart from Safari, and always opens at the plain address, so `?me=1` in Safari never reaches it. Unticking counts the device again. It takes effect from the next time the app opens, and anyone can use it. Help → *Settings, Language & Stats* explains it.
- Under the hood:
  - The client is `docs/js/usage.js`, a classic script loaded before `main.js`. The service worker pre-caches it, so a launch from the Home Screen or offline from the saved app counts like any other visit. The worker already left cross-origin and non-GET requests alone, so the beacon (a POST to the dashboard) is never intercepted or cached.
  - The app's own reloads aren't counted as a new visit: when a new version takes over or the app failed to start, `index.html` marks the reload and the client skips it once. A reload by hand counts.
  - The app has no routes (`location.pathname` never changes), so it's one hit per page load.
  - No `Referrer-Policy` or Content-Security-Policy on the page or from GitHub Pages; either could make every hit arrive as `Origin: null` and be refused.
  - Tests: `server/test/usage.test.mjs` runs the client in a stand-in page (the fields, `?f=` and `?me=1`, the address bar, the skipped reloads, the Settings switch) and checks the page and service-worker wiring. Checked in the browser too, at phone size in both languages.

## [1.22.4] – 2026-11-27

### Fixed
- **The ? help buttons are round on phones.** They showed as tall ovals (24×44) on narrow screens, because every button there gets a minimum height of 44 px to be easy to tap. They're circles again, and an invisible area around each one keeps the tap target 44 px tall. It reaches only 4 px to the sides, so the × close button next to it still works to its edge. Checked at phone width on Settings, Play with friends, Suggestions and Stats → Your devices; desktop is unchanged.

## [1.22.3] – 2026-11-27

### Fixed
- **A file the server fails to send no longer leaves the app blank.** Right after the v1.22.2 deploy, GitHub Pages answered "503" for one file (`js/coach/MatchLessons.js`) while the page was reloading onto the new version. With one file missing the app can't start, and the page stayed blank until it was opened again. Now:
  - The service worker tries a file again, twice, when the server answers with an error (5xx) or doesn't answer, after 0.4 s and then 1.2 s.
  - The page itself is retried the same way. If the server still fails, the saved copy of the app is shown instead of an error page.
  - If the app still didn't start, the page reloads once by itself, 1.5 seconds after loading. This covers a first visit, before the service worker is there. It happens at most once a minute, so a real fault can't make it reload over and over.
- Checked in headless Chrome with a test server answering 503 for that file:
  - **An update:** without this change, the app didn't start, as on the live site. With it, the app started, with no extra reload.
  - **A first visit:** without this change, the app didn't start. With it, the page reloaded once and the app started.
  - **A file that never loads:** exactly one extra reload, then it stops.
  - **Normal loads:** no extra reload.

## [1.22.2] – 2026-11-27

### Added
- **Help: "Play on more than one device".** A new Help section, in English and Spanish, on keeping one record across your devices:
  - linking, and adding another device with the code or a shared link
  - the iPhone and iPad catch: a Home Screen app keeps its own stats, apart from Safari, so type the code there
  - what is combined and what stays on each device
  - how streaks combine
  - how each match reaches the other devices
  - reset, unlink and delete
  - what the server stores, and that anyone with the code can see and change the record
- Ways in:
  - a "How do I…?" question: "Keep one record on my phone and tablet"
  - a **?** next to the *Your devices* heading on the Stats screen
  - a link from the Stats line of Help

### Fixed
- The English Help heading "Settings, Language & Stats" showed a literal `&amp;`.

## [1.22.1] – 2026-11-27

### Fixed
- **The app could stay broken on the first visit after an update.** A returning visitor's previous version can serve some of its old files on that visit. When an old file lacks something the new version needs, the app doesn't start (seen on v1.22.0: "StatsMerge.js does not provide an export named 'foldEntries'"). The page was meant to reload once when the new version took over, but only within 30 seconds of loading. On a slow connection the takeover can come later, and the page then stayed broken until the app was opened again. It now reloads whenever the takeover comes if the app never started. A page where the app is running still never reloads after 30 seconds, so a game in progress isn't interrupted.
- Checked in headless Chrome with a test server that delayed the new version's takeover to about 45 seconds:
  - v1.22.0 stayed broken
  - this version reloaded at about 42 seconds and started, three runs out of three
  - a running app wasn't reloaded

## [1.22.0] – 2026-11-26

### Added
- **One record across your devices.** Stats → **Your devices** links your phone, tablet and computer so they keep one lifetime record: stats, badges and Your signals, counting the matches played on all of them. There's no account:
  - **Link my devices** gives a sync code (12 letters and numbers, like `K7QM-4RTX-9HPB`).
  - **Share** sends a link that opens the question on the other device. You can also type the code under **I have a code**.
  - A device that already has stats adds them to the record. One that was linked to the same record before sends only what it played since.
  - **Reset stats** on a linked device resets the record on every device, and keeps the badges. The two-tap button says so.
  - **Unlink this device** keeps a copy of the record's stats on it.
  - **Delete synced record** (two taps) wipes the record from the server. Every device keeps the stats it shows, and the others say the record was deleted.
  - Badges that only the combined record earns are added without a toast.
  - Matches played offline go up when the device is back online.
  - Quiz history, settings and saved games stay on the device.
  - English and Spanish. The Help page's Stats line mentions it.
- What the server keeps for a record: the totals, the match results (for the streaks) and what each device sent, under a hash of the code. No name, email or game moves.

### Changed (internal)
- `domino-rooms` Worker:
  - new SQLite Durable Object `StatsRecord` (migration v3) and `POST /records`, `/records/sync`, `/records/delete`, with the same origins and CORS as rooms and suggestions
  - a batch counts once by its id, and times ahead of the server's clock are capped
  - a reset that arrives late rebuilds the record from the stored batches
  - deployed before this release
- New `docs/js/stats/StatsSync.js` keeps the code, what's unsent and the batch on its way. While a device is linked, `PlayerStats` shows the record's totals plus what isn't confirmed yet. It syncs at match end, when the app opens, when it comes back online, right after a reset, and when the app or the Stats screen comes back after a while.
- New `docs/js/ui/SyncUI.js`. `StatsMerge` gained `stripStats` and `foldEntries`: a long offline backlog folds to one entry a match and goes up in parts.
- Tests: `server/test/stats-record.test.mjs`, 15 tests (59 server tests in all). Devices, each with its own storage, run the app's own recorder and sync against the real routes on Node's SQLite. They drop answers, go offline, reload, reset, unlink, re-link and delete, and must end with the same totals, streaks and badges as one device that played everything. Details in `docs/CROSS_DEVICE_STATS.md` (P2 results).

## [1.21.2] – 2026-11-25

### Changed (internal)
- **Groundwork for one record across devices.** Nothing changes on screen, and stats count exactly as before. Under the hood, each hand, its suit signals, a match's coaching data and a match result are now recorded as separate entries. Each entry is added to your totals the same way a record from several devices will be combined once devices can be linked. The design is in `docs/CROSS_DEVICE_STATS.md`.
- New `docs/js/stats/StatsMerge.js` combines entries:
  - counts add, and "largest" fields keep the maximum
  - Your signals sums add
  - badges are combined, keeping the earliest date
  - the win streaks are worked out from the match results in the order played

  It now holds the stats defaults, moved from `PlayerStats`. `PlayerStats` records through it. The saved `7fichas_stats` object and every caller are unchanged, so there's nothing to migrate.
- Tests (44 server tests in all):
  - `server/test/stats-merge.test.mjs` checks that one device and three devices syncing in any order end with the same totals and badges, including through resets, even one that arrives late.
  - `server/test/player-stats.test.mjs` plays 40 matches on a frozen copy of the v1.21.1 recorder and on the new one. They start from no saved stats, from a real saved object and from an older saved shape, with a reset and a reload in the middle of a match. After every match, every number, badge date and saved object matches.
- The rooms Worker doesn't use these files, so it needs no redeploy.

## [1.21.1] – 2026-11-21

### Changed (internal)
- **Matar la salida, built and switched off.** A new rule for the AI: the opponents of the hand's leader cover the leader's salida number whenever it shows. They skip the cover in four cases: their team holds every remaining tile of that number (or very likely does), the cover would show a number the leader's partner signaled, the leader no longer has fewer tiles than both of them, or covering would risk hanging a double. It ships off (`SmartAI.killSalida`), so play doesn't change. In testing against personas it cost the opponents about 2.6 points of the hands it acts on, and in self-play it made no difference. Details in `docs/DESIGN.md` 0l.
- `ISMCTSEvaluator.ismcts()` takes an optional root-move filter, so Master searches only the moves a rule allows. `PlayerView.getPlayersLackValueProbability()` gives the chance that a set of players holds none of a number. When the rule is on, the debug log shows a "Matar la salida" line.
- `tools/tournament.js`: variant `kill-salida`, with a report of how often the rule acted, which exceptions stepped aside, and how the hands it acted on ended.
- Real games: in Mario's group's games from the domino-tracker app (410 hands), the team that leads wins 59.2% of hands between equal teams (95% interval 53.7–63.7%). That's the same as Master playing itself (58.6%). The script is `scripts/opening_edge.py` in that repo.
- The rooms Worker bundles the AI, but the rule is off, so the Worker needs no redeploy.

## [1.21.0] – 2026-11-21

### Added
- **Export my games.** The app now keeps every move of your finished matches against the AI on your device: the four hands dealt, who opened, each play and pass with the board ends at that moment, Genín's pick for each of your plays (and whether you had asked him first), and how each hand ended. Stats → **Export my games** downloads them as a file, `7fichas-games-YYYY-MM-DD.json`. The newest matches are kept, up to 200 or about 1.5 million characters (roughly 150 matches). Nothing is sent anywhere, Reset stats doesn't delete them, and matches in a room with friends aren't saved. In English and Spanish.

### Changed (internal)
- New `docs/js/stats/GameLogStore.js`, localStorage key `7fichas_game_logs`. `serializeMatch()` turns a finished `MatchHistory` into the log (format 1: each move is `[seat, tile, end, leftEnd, rightEnd, coach?]`, the ends being the ones showing before the move). `add()` keeps the newest matches and, when storage is full, drops the oldest tenth and tries again; it never throws. `StorageService.set` now returns whether the write succeeded.
- `MatchHistory.startHand()` takes the dealt hands (`startingHands`, tile keys per seat) and `Game.newHand()` passes them; multiplayer hands leave it null. The rooms Worker bundles `Game.js` but only reads the opener from its history, so it needs no redeploy.
- `main.js` marks your turn analysis with whether Genín's advice was showing (`adviceShown`) and saves the log when a single-player match ends.
- `tools/human-games.js <export.json> [--json]` reads an export: the salidas you chose and how many more tiles of the salida number you held, whether that number still showed after each opponent's first turn, your passes with it showing or covered, how often it was your longest number, and how often you played Genín's pick.

## [1.20.1] – 2026-11-13

### Changed
- **Suggestion emails go through Brevo.** v1.20.0 could only email the organizers through SendGrid, which no longer has a free tier, so the emails were never switched on. The server now sends through Brevo first (the free service TripPlanner and Bird Tracker already use) and keeps SendGrid as a fallback, tried only if Brevo is not set up or refuses the message. Nothing changes in the app: suggestions were being saved and listed in the inbox all along.

### Changed (internal)
- `server/src/email.js`: providers are tried in order, Brevo then SendGrid, each only if its key is set. New Worker secrets `BREVO_API_KEY` and, optionally, `BREVO_FROM_EMAIL` (default: the first address in `OPERATOR_EMAILS`); the sender has to be one verified in Brevo. With Brevo, all organizers are on one message; with SendGrid each still gets a separate copy. A refused email is now logged with the provider's own reason.
- Tests: 4 more in `server/test/suggestions.test.mjs` (33 server tests in all): Brevo first, Brevo alone, fallback to SendGrid when Brevo refuses or cannot be reached, no usable recipient.
- Worker-only change: the site files differ from v1.20.0 only in the version number.

## [1.20.0] – 2026-11-13

### Added
- **Suggestions & bug reports.** A 💬 button in the bottom-right corner opens a short form: 💡 Idea or 🐞 Bug, a message (up to 2,000 characters) and an optional name. Each one is saved and emailed to the organizers, together with the app version, the screen it was sent from, the AI levels and the language. The button is hidden while a hand is being played, because the tiles fill the bottom of the screen, and over the match debrief, which has its own buttons in that corner. It is there on the start screen, on the hand-end and match-end cards, and over Settings, Stats and the room. If a message can't be sent, it stays in the form.
- **Suggestions inbox** for the organizers: Settings → *Suggestions inbox (admin)*, or the direct link `…/?admin=suggestions` that each email carries. It asks for the admin PIN and lists the open items newest first, each with **Mark done**; done items are behind *Show N done*, each with **Reopen**. The PIN is kept on the device until the server refuses it or you tap *Forget the PIN on this device*.
- **Help**: a new section, "Suggestions & Bugs", and a "How do I…?" entry under Feedback.
- All of it in English and Spanish.

### Changed (internal)
- Server (`domino-rooms` Worker): `POST /suggestions` (anyone), `GET /suggestions` and `PATCH /suggestions/ID` (admin, `X-Admin-Pin` header). Suggestions are stored in a new SQLite Durable Object, `SuggestionBox` (migration `v2`; free plan). CORS now also allows `PATCH` and the `X-Admin-Pin` header; the origin check is unchanged. The Worker has to be deployed before the site.
- Limits on the public endpoint: 5 messages per 10 minutes and 30 per day from one sender (one IPv4 address or one IPv6 /64, kept only as a hash and for a day at most), 300 saved per day from everyone together, and a 16 KB request body. Ten wrong PINs from one sender close the inbox to that sender for 15 minutes.
- Email goes through SendGrid's HTTP API: one request per suggestion, with a separate copy for each address in `OPERATOR_EMAILS`, and at most 50 suggestions emailed per day (later ones are saved and listed, not emailed). A failed email never loses the suggestion.
- Worker secrets: `ADMIN_PIN`, `SENDGRID_API_KEY`, `OPERATOR_EMAILS` and, optionally, `SENDGRID_FROM_EMAIL` (default: the first operator address). Without `ADMIN_PIN` the inbox is closed to everyone; without the email secrets, suggestions are saved but not emailed. `server/.dev.vars.example` has local values for `wrangler dev`.
- Tests: `server/test/suggestions.test.mjs` (14 tests) runs the Worker's own handler on Node's SQLite, with SendGrid replaced by a recorder: submit, length cap, rate limits, admin list, Mark done / Reopen, wrong and missing PIN, missing secrets, CORS.

## [1.19.0] – 2026-11-12

### Changed
- **Master weighs its options more sharply.** Master picks a move by playing the hand out many times in simulation, and it has to split those simulations between the move that looks best so far and the ones it has tried less. Since v1.14.0 it judges a hand by what it does to the chance of winning the match, and one hand usually moves that chance only a little. The setting that splits the simulations still assumed plain win-or-lose results, so Master spread them almost evenly over its moves and gave its best candidates too little attention. The split now follows how much the hand can change the match at the current score: more focus in most hands, and the same wide look as before late in a close match, when one hand decides everything. Over 8,000 matches against the previous version, Master won **52.2% ± 1.1%** (CI 51.1–53.3). This covers the AI partner and opponents at Master and the AI seats at multiplayer tables. Beginner and Experienced don't use this search and play as before.
- **Genín is unchanged.** His advice, the "Why?" percentages and the play grades come from hand-level win rates, which already use the full range, so none of his numbers move.

### Changed (internal)
- `ismcts()` takes the UCB exploration constant as a fourth argument. `ISMCTSGameState.rewardRange()` returns the gap between winning and losing a 21-point hand under the reward in use: for `match`, 0.23 at 0–0, 0.34 at 50–50 and 1 at 80–80; 1 for the win/loss rewards. `SmartAI.ismctsExploreAuto` (now on) multiplies `ismctsExploration` (0.7071) by that range, held between 0.1 and 1.
- The 52.2% is four 2,000-match runs of the same comparison: 53.2% and 52.9% with the scaling as the challenger, then 50.6% and 52.1% from the released code with the old fixed constant as the challenger (it won 49.5% and 47.9%). The four agree within chance.
- Sweep, one 2,000-match run each against the fixed constant: scaled from base 0.35 44.0%, 0.5 49.4%, 1.0 53.8%, 1.4 48.9%; a fixed 0.2 with no scaling 47.9%. The scaling is what helps, and the textbook base 0.7071 sits on a plateau, so no constant was tuned.
- Against human-like test players, Master opponents won +1.6 ± 4.6 points more with the scaling (1,520 matches): not significant alone, same direction as self-play.
- Built and measured in the same round, left off (docs/DESIGN.md 0k). A match-equity table that knows the hand's winner opens the next hand (`matchEquityOpening`, reward `'match-salida'`; the opening team wins 58.6% of later hands): 50.9% ± 1.5% over 4,000 matches. Scoring a pip-tied cerrado for the closer in the search, as the rules do (`ismctsTieToCloser`; 1.9% of hands): 50.0% ± 2.2%.
- Harness: variants `explore-C` (fixed; `explore-0.7071` is the behaviour before this version), `explore-auto-C`, `reward-match-salida` and `tie-close`, which can be joined with `+`. `--all-variant` with `--ab` is now the base for both teams with the challenger's variant on top (it used to drop the challenger's variant). `--hand-points` also reports the opening team's share of hands and the pip-tied cerrados. Everything is in docs/DESIGN.md, sections 0j and 0k.

## [1.18.1] – 2026-11-12

### Fixed
- **Genín praised the [6|6] that opens the first hand.** That tile has to be played, so it isn't a decision, but the hand-end card could still say "Your [6|6] on play 1 was the AI's top pick — nicely read." The card now picks its moment only from real decisions: a forced play (only one legal move), the opening [6|6] or later in the hand, is never praised or faulted. If nothing else stands out, the card shows its plain verdict. Play numbers still count every tile you played.
- **Asking Genín on the forced opening** showed the [6|6] with "La Salida — open strong!", as if there were a choice. It now says the first hand always opens with the [6|6] and there's nothing to decide.

## [1.18.0] – 2026-11-12

### Changed
- **The AI notices a double that wasn't played.** When a player puts another tile on an end showing, say, 5 while the 5|5 is still out, the 5|5 would have fit there. So they probably don't hold it. The AI used to ignore this. It now lowers that player's chance of holding the double, to about half and never to zero, because players do sometimes keep a double. In testing, a player who makes such a play holds the double half as often as the tile counts suggest, and it comes up about 58 times a match. Master reads hands more accurately (Brier 0.2040 → 0.2028). In a 2,000-match A/B against the previous version, Master won **53.1% ± 2.2%** of matches (CI 51.0–55.3; 51.7% / 54.6% by seat assignment). This covers the AI partner and opponents and the AI seats at multiplayer tables. Experienced plays the same as before (in the same test at that level, the version that doesn't read the clue won 50.7% ± 2.2%).
- **It reads a person differently from the AI.** You may keep a double on purpose: while your partner is playing that number (if they square the board to it, you can extend it on both ends and make the opponents pass or spend their tiles of that number), or when your partner is out of that number and ahead. In those two situations the AI draws no conclusion from your play. Everywhere else it reads you as above. The AI itself doesn't hold doubles there (Master plays the double sooner when its partner is on the number), so AI seats are read the same way in every situation. Against test players who keep doubles in those two situations, this reads their tiles better in 8 of 8 runs. Against one who never keeps a double it costs a third as much.
- **Genín reads the table the same way**, so his advice, the "Why?" percentages and the play grades come from the sharper reads. At a table with friends he reads each friend as a person and each AI seat as the AI.

### Changed (internal)
- `SmartAI._sendWithheldDouble` reports each such play to the four views with its public situation (`doubleHoldSituation`: `ordinary`, `partnerOnSuit`, `partnerOutAhead`). `PlayerView.applyWithheldDouble` turns it into a sampling weight for that one tile (`tileFactors`, applied in `_samplingWeight`), so ISMCTS determinization and the marginals behind `getProbability` both see it. The lowest weight seen in a hand stands, so repeats don't compound.
- Weights (`WITHHELD_DOUBLE`): `flat` is 0.35 in every situation, for AI seats; `human` is 0.35 / 1 / 1. A weight of 0.35 turns a 33% chance into about 15%. `PlayerView.setHumanSeats` names the seats people sit in: seat 0 in single player; in multiplayer the lobby's seats on the client and the room's seats on the server (`RoomEngine._setDifficulties`, kept current when the AI takes over a seat).
- Measured per level, each playing itself: after the clue the double is held 49% as often as chance says by Master, 32% by Experienced, 45% by Beginner. Flat 0.35 was the best weight tried at every level and better than not reading in 8 of 8 shards (Brier −0.0012 / −0.0020 / −0.0016).
- Re-run from the released code with the challenger not reading the clue: Master 47.0% ± 2.2% (CI 44.9–49.2), the mirror image. The two runs together give the reader 53.1% ± 1.5% of 4,000 matches.
- Against human-like test players, Master opponents won +0.9 ± 4.5 points more (default personas) and +1.7 ± 4.5 (a persona that keeps doubles in the two situations): not significant alone, same direction as self-play.
- Harness: `--double-read SPEC,...` paired check, `no-double-read` and `double-read[-SPEC]` variants, `--persona-habits`, and a test habit `holdDoubleCtx` in `tools/personas.js` that is off in the normal population (seeded personas are unchanged). Everything is in docs/DESIGN.md, section 0i.

## [1.17.0] – 2026-10-29

### Added
- **Your signals (Stats).** A new section shows how much your plays tell the table about your hand, compared with Master: opening with a double, opening with another tile, the new numbers you bring out, and squaring the board (cuadrar). After each hand, once the tiles are public, the app checks how many tiles of each suit you signaled you actually still held, against what anyone at the table could have expected. 100% means your plays are as revealing as Master's; lower means your play hides your hand, from your opponents but also from your partner. Each row shows a verdict (less / about like / more readable than Master, or too early to tell), a bar with the likely range, and how many signals and hands it rests on. The range narrows as you play: new numbers give a useful reading within about 10 matches, while leads and cuadrars take many more. Counts start with this version, also in matches with friends (a hand resumed after a reconnect is left out), and Reset stats clears them. In English and Spanish; Help mentions it under Stats & badges. The AI doesn't use it in play.

### Fixed
- **Reset stats could leave numbers behind for a first-time player.** On a device with no saved stats yet, the stats were built on the app's own default values, so playing changed those defaults and a Reset in the same session left the numbers as they were. Stats now always start from a fresh copy.

### Changed (internal)
- `ai/SignalProfile.js` keeps per-hand sums and gives each signal type an estimate with a 95% range (`interval()`, the hand as the unit, from 8 hands); `PlayerStats.style` stores it, `recordStyleHand()` adds a finished hand. Harness: the `--signal-honesty` report adds the typical range width per signal type.

## [1.16.0] – 2026-10-28

### Changed
- **The AI trusts what your plays say about your hand.** The AI guesses the hidden hands from the play: who passed, each player's salida, which suits each player brings out, and which ends they avoid. It used to give those clues too little weight, so its guesses about who holds which tile were too timid. It now counts them about three times as strongly. Master reads hands more accurately (Brier 0.2061 → 0.2038, and its probabilities now come out calibrated on their own). In a 2,000-match A/B against the previous version, Master won **54.1% ± 2.2%** of matches (CI 51.9–56.3; 53.7% / 54.5% by seat assignment). Against human-like test players, Master opponents won 4.4 points more often. This covers the AI partner and opponents and the AI seats at multiplayer tables. Experienced plays the same as before (50.6% ± 2.2% in the same test).
- **Genín reads the table the same way**, so his advice, the "Why?" percentages and the play grades now come from the sharper reads.

### Changed (internal)
- `PlayerView.affinityPower = 3`: `_sampleValidDeals` weights each possible holder by its suit affinity cubed. That sampler feeds both ISMCTS determinization and the MC marginals behind `getProbability`. The Platt curve is kept as tested; at k = 3 a refit is ≈ identity (a = 1.006, b = 0.003), so the curve costs 0.0001 Brier and could be retired.
- Found with the new harness layer report (`--prob-layers`, BACKLOG 0c phase 2), which scores every prediction at each inference layer on the same positions:
  - passes do 66% of the hand-reading, tile counts 14%, suit signals 16%;
  - the calibration drift the Platt curve corrects came from under-weighted signals.
- `--signal-powers` sweep over the same positions, k = 1 / 1.5 / 2 / 3 / 4: Brier 0.2061 / 0.2052 / 0.2045 / 0.2038 / 0.2038. k = 4 is over-confident and worse early in the hand.
- New harness variant family `affinity-powK`.

## [1.15.0] – 2026-10-28

### Added
- **Reset stats.** A button at the bottom of the Stats screen starts the count over: matches, hands, cerrados, Genín agreement and quizzes go back to zero, and earned badges are kept. It takes two taps; the first arms it for 4 seconds ("Tap again to reset (badges are kept)"). After a reset, Stats shows "Counting since <date>" at the top. Useful for measuring your agreement with Genín under today's grading, which has scored Master plays by simulated win rate only since v1.9.0. Help mentions it under Stats & badges.

## [1.14.0] – 2026-10-28

### Changed
- **Master now plays the match, not just the hand (BACKLOG 0g.3b).** Master's search used to judge every simulated hand the same way at any score: win the hand, plus a little extra for points. It now judges each hand by the team's chance of winning the match from the score that hand leaves. Ahead 90–40, any win ends the match, so Master goes for the safest win. Behind 20–85, small wins barely help, so it takes risks for a big haul. And all match long it values points more, since points are what reach 100. In a 2,000-match A/B against the previous reward, it won **56.0% ± 2.2%** of matches (CI 53.8–58.2; 57.6% / 54.4% by seat assignment). This covers the AI partner and opponents at Master, and the AI seats at multiplayer tables.
- **Genín is unchanged.** His advice, the "Why?" percentages and the play grades still use the hand-level reward, so his numbers still mean how often the hand was won and the 5 / 15-point grade bands keep their calibration.

### Changed (internal)
- New `ai/MatchEquity.js`: the chance of winning the race to 100 from any score, computed at load from the points-per-hand distribution of 600 Master self-play matches (4,535 hands, mean 21 points, no ties). `ISMCTSGameState` reads the match score from the game state and has a new reward mode, `'match'`, which is now the SmartAI default. Genín's searches run with `'margin'` (`COACH_REWARD_SHAPING`).
- Isolation A/B: the same equity curve, but scoring every hand as if played at 0–0 (`reward-match-blind`), won only **47.3% ± 2.2%** (CI 45.1–49.5) against the score-aware default. Reading the match score is worth about 2–3 points of match win rate on its own; the rest of the gain comes from valuing points more throughout the match.
- Harness: new `--hand-points` report; new variants `reward-match` and `reward-match-blind`; `reward-margin` now reproduces the v1.3.0 reward.

## [1.13.0] – 2026-10-25

### Added
- **Help has a "How do I…?" index.** Help now opens with 25 plain questions in 7 groups — Getting started, Playing a hand, Scoring, Genín's coaching, After the match, Playing with friends, Playing better. Each one jumps to its answer and highlights it for a moment; every section has an "↑ Index" link back. In English and Spanish.
- **"?" where you need it.** A small "?" opens Help at the right section from the room window (Play with Friends), Settings, the match debrief, and the hand-end card (Genín's advice). Help opens on top, and the window you came from stays open behind it.
- **New Help sections** for what it didn't cover: who leads each hand, the puntas, the cerrado and how it scores, table moments (capicú, cerrado, slam, zapato, comeback), asking Genín, the hand-end card and Why?, how plays are graded (including the win-rate bands and what isn't graded), Quiz Me, each debrief tab, and the language switch.

### Fixed
- **Help said a blocked game's winners score "the difference".** They score the other team's remaining pips (and a cerrado tie goes to the team that closed) — now explained under Scoring as the cerrado, which is how a game is blocked here.
- **Help listed the wrong colors for "Show who played"** (cyan / purple); they are white (you), blue (partner), red (Opp 1) and yellow (Opp 2).
- Help no longer says the Play Style Analysis needs your own Claude API key — it works through 7 Fichas' own server.

### Removed
- **The "Claude API Key" section in Settings.** It asked players for their own key, but the Play Style Analysis has gone through 7 Fichas' own server for a while and never used it — so Settings now has just Player Difficulty. A key saved there by an earlier version is deleted from your browser the next time the app opens. The debrief's "configure your key" note (which could no longer appear) is gone too, and the README no longer says a personal key is required.

### Changed (internal)
- New `ui/HelpUI.js` (index, jump + highlight, `data-help="<section>"` context buttons); Help moved out of `main.js`. `ClaudeService` keeps only the analysis call; `SettingsUI` only the difficulty buttons. Icon-only buttons with a translated tooltip now get the same translated screen-reader label.

## [1.12.0] – 2026-10-24

### Added
- **Rematch, everyone together (play with friends, part 3).** After a match each player taps **Rematch** — on the match-end card or at the bottom of the debrief — and the new match deals, same seats, once everyone at the table has. Until then the button shows who you're waiting for, so nobody is pulled out of their debrief. The host can also **Start now** from the room (for a friend who stepped away), and **Room** (top) still lets you change seats or AI levels first; a seat left empty is filled by the AI.
- **Quick reactions.** Tap 😀 for 6 emojis (👍 👏 😂 😮 😬 🔥) and 6 table phrases — ¡Buena! / Nice!, ¡Qué suerte! / Lucky!, ¡Dale, juega! / Your move!, ¡Bien jugado, pareja! / Well played, partner!, ¡Ay! / Ouch!, ¡Te lo dije! / Told you!. A reaction pops up by your seat on everyone's screen (phrases in each player's own language) and is noted in the game log. Fixed choices only — no free text; one every 1.5 s.
- **Turn timer (optional).** The host can set 30 s or 60 s per turn in the room (off by default). A countdown shows on the seat whose turn it is — yellow in the last 10 s — and when it runs out the seat flashes **¡Tiempo!** (your hand glows if it's you). It's a nudge only: nobody plays for you. Each screen counts from when the turn appears there, after the AI's paced moves.
- Help → Play with Friends explains reactions, the timer and the new rematch.

### Changed (internal)
- Room messages: `rematch`, `setTimer {seconds}`, `react {id}` → `reaction {seat, id}`; the room status (`lobby`) now carries `rematch` and `turnTimer` and is re-sent at each hand and match end (the room window now shows "Match over" after a match). Rooms saved by earlier versions load with the timer off.
- Every new match fills open seats with the AI (it used to happen only on the host's Start).
- New `multiplayer/reactions.js` (must match the room's list — tested). Server tests: rematch, reactions, timer.

## [1.11.0] – 2026-10-23

### Added
- **Genín in multiplayer (play with friends, part 2).** Everything Genín does in single player now works at a multiplayer table, for each person separately:
  - **Advice:** tap Genín on your turn for his pick and the reason, at Master strength.
  - **Hand-end card:** after each hand, the outcome, a verdict and your key moment — "why" and the simulated win rates included.
  - **Debrief:** **Review Game** at the end of the match opens the full debrief (summary, lessons, key moments, every play, your grades); its button takes you back to the room for a rematch.
  - Your plays are graded and count toward your lifetime Genín agreement, as in single player.
- **Genín runs in your own browser** and uses only what you can see: your hand, the plays, and how many tiles each player holds — the free room server does no extra work. Tested against a Genín that sees the whole table: identical advice, grades, win rates and reasons in 825 of 825 decisions.
- **Help → "Play with Friends"** (en + es): how to create a room and invite friends, choose seats (partners or opponents) and AI levels, what changes at the table (the room passes for you; Genín coaches each player), getting your seat back after a lost connection, and rematch / leave.
- **Your coaching survives a reload.** Phones often drop a background tab and reload it when you come back; the room restores the table, and your browser now keeps Genín's analysis of your earlier plays, so the hand-end card and the debrief still cover the whole match. (Kept for the current room only; a rematch starts clean.)

### Fixed
- **The winning (or closing) tile of each hand reached other players after "hand over".** The room announced the end of the hand before the move that ended it, so capicú / cerrado effects were worked out before that tile was on the board. The room now sends the move first. (Server fix; applies to everyone on v1.10.x too.)

### Changed (internal)
- Prediction quizzes stay single player: grading a prediction needs the other players' hands at that moment.
- "What closing would have scored" needs everyone's pips; in multiplayer it is settled from the revealed hands when the hand ends (`settleCloseOutcomes`, same rule as before).
- A hidden hand keeps its size when Genín's search copies the table (otherwise the search would think that player had dominoed and skip the simulation).
- New `multiplayer/MatchHistoryStore.js`; the room's `sync` now includes the match number. New tests in `server/test/genin.test.mjs` (included in `npm test`).

## [1.10.1] – 2026-10-23

### Fixed
- **The first visit after an update could run a mix of old and new code.** Only `main.js` and `styles.css` carry a `?v=` cache-buster; the other ~40 modules were served from the previous version's service-worker cache until the new worker took over, so the page could load the new `main.js` with old modules. Seen in Safari on v1.10.0 as raw labels in the multiplayer window (`mp.title`, `mp.name`, …) and a `v1.5.0` version chip; a mismatch like this could also break a release outright. Now, when a new version's service worker takes over a page the previous one served, the page reloads itself once (only within 30 s of loading — never mid-game, and not on a first-ever visit). Reproduced and verified in headless Chrome: v1.5.0 cached → new release → one automatic reload → all v1.10.x.
- The service worker now bypasses the browser's HTTP cache (GitHub Pages sends `max-age=600`) when pre-caching and when caching new files, so a new version can't store leftovers from the previous one.

## [1.10.0] – 2026-10-23

### Added
- **Play with friends (networked multiplayer, part 1).** 2–4 people, each on their own phone or computer, at one table — partners, opponents, or a full table of four — with the AI filling any empty seat at Beginner, Experienced or Master.
  - **Create or join a room** from the new 👥 button: a 6-character room code and an invite link (`…/domino-advisor/?room=K7Q2XM`). Opening the link asks for your name once, then seats you.
  - **Lobby:** the four seats drawn like the table from your point of view (your team cyan, opponents red); anyone can move to a free seat; the host (room creator) sets AI levels and starts the match, and can rematch with the same seats.
  - **At the table you are always at the bottom**; other people show by name, AI seats show their level. AI moves are paced so everyone can follow; your own move appears as soon as the room confirms it.
  - **Your hand stays secret:** the room server holds every hand and sends each player only their own — other hands are revealed at the end of each hand, as in single player.
  - **Dropped connection or reload:** you rejoin the same seat with the same hand. If someone stays away for 60 s the host can give their seat to the AI; it comes back to them when they reconnect.
  - Multiplayer matches count in your lifetime stats and badges, from your seat. Genín's advice, the hand-end card and the debrief are not in multiplayer yet (next part).
  - Runs entirely on Cloudflare's free plan (one Durable Object per room); design and measurements in [docs/MULTIPLAYER.md](docs/MULTIPLAYER.md).

### Changed (internal)
- New `server/` (Cloudflare Worker `domino-rooms`): `RoomEngine` (pure room logic — rules, lobby, AI seats, per-player views, save/replay of the deal + plays record), `GameRoom` Durable Object (WebSocket Hibernation API, storage, alarms), Worker routes; Node tests (`server/test/`: room engine incl. a 25-match soak with reloads and a hidden-tile leak check, the browser adapter mirroring the server, an end-to-end WebSocket match).
- Client: `multiplayer/RemoteGame.js` (stand-in for `Game` — seat rotation, hidden hands, AI pacing), `multiplayer/MultiplayerSession.js`, `ui/LobbyUI.js`; `main.js` enters multiplayer mode only when the page URL has `?room=`.
- The engine runs outside a browser: `Game.newMatch(tiles)` / `newHand(tiles)` accept a fixed deal; `i18n` and the `?debug=ai` flags no longer assume `localStorage` / `window` / `document`. `GameState.nameOverrides` shows player names. Single player is unchanged.

## [1.9.0] – 2026-10-23

### Changed
- **At Master, plays are graded by Genín's simulation, not the static score.** Genín's pick at Master comes from ISMCTS, but grades used the static score gap, and the two disagreed often (in testing they agreed on only 43% of deviations; the biggest static "mistake" had a 0-point win-rate difference). Now a play that isn't Genín's exact pick is graded by how much simulated win rate it gave up — **good ≤ 5 points, questionable ≤ 15, mistake > 15** — computed from the same rounded numbers the explanation shows ("~60% vs ~55%"), so a grade never contradicts them. When the search barely explored your move (< 30 visits) or there is no simulation (priority shortcuts like a forced domino or cerrar, and all other levels), the static score is used as before. This flows into the hand-end card, the debrief (stat strip, patterns, key moments), lifetime Genín agreement, and the Claude analysis.
- **The grading search is twice as large (2,000 iterations)** for steadier grades — about +15 ms per play. Measured over 40 Master matches: a grade now jumps between "good" and "mistake" on re-analysis ~2% of the time (vs 6–7% for static grades).
- **Genín's advice is the reference when you asked for it.** He computes advice once per turn: reopening his bubble shows the same tile, following his advice is always graded optimal, and if you play something else the explanation compares against the tile he showed you (a fresh search could prefer a near-tied different tile about a third of the time).
- The hand-end card now picks its key moment by the same impact ranking as the debrief (simulated cost first).

### Added
- When no single strategic factor explains why Genín's tile is better, the explanation still shows the simulation's numbers ("… was stronger. Simulating many possible opponent hands, the AI won ~52% with [2|1] vs ~46% with [3|2]") instead of a bare statement.

### Changed (internal)
- `MatchHistory`: `WR_GOOD_PTS`, `WR_QUESTIONABLE_PTS`, `WR_MIN_VISITS`, `winRateDropPts()`; `_evaluatePlay` grades by simulation first. `SmartAI.analyzeHumanTurn(…, adviceMove)` with a `GRADING_ITERATIONS = 2000` search, plus `recVisits` / `playedVisits`; `getRecommendation()` also returns the chosen `move`. `MatchLessons.impactOf` / `byImpact` shared with `HandFeedback`.
- Backlog: merged the duplicate Medium "Multi-human play" into the High "Multiplayer game" item (networked play chosen).

## [1.8.0] – 2026-10-23

### Added
- **Visual effects for key moments (UX-A).** Short, subtle table effects (about 1.5 s) for any player, in team color — cyan for your team, red for the opponents:
  - **Capicú** — when the winning tile joins two *different* puntas (so it could go on either end), it slams in gold, both puntas pulse gold, and a **"¡Capicú!"** banner pops over the table. Equal puntas never make a capicú. In testing, about 1 hand in 12.
  - **Cerrado** — the closing tile slams and both locked puntas pulse in the closing team's color, with a **"Closed on 4s!" / "¡Cerrado a 4s!"** banner; the end-of-hand modal now waits 1.5 s so you see the locked board first.
  - **Domino** — the existing slam (also on any [6|6]) now glows in the player's team color.
  - **Zapato** and **comeback** on the match-end screen when your team wins: a gold **"¡Zapato! 118–0"** (opponents at 0) or a green **"¡Remontada! Ibas perdiendo por 88"** (won after trailing by 50+).
  - Respects the system "reduce motion" setting: no scaling or pulsing, just color and a fade.

### Changed (internal)
- `docs/js/coach/MatchMoments.js` — pure detection: `isCapicu`, `maxDeficit`, `matchHighlights` (`COMEBACK_MIN_DEFICIT = 50`).
- `main.js`: `_prepareHandEndEffect` sets the effect inside `onHandEnd` (before the engine's re-render); the two puntas are marked during `renderChain`; one `_handEndDelay(reason)` is shared by the hand-end and match-end timers (they must stay equal so the final hand's stats land before the match's).
- Backlog: UX-E (tile slam) was already built; marked shipped with the team colors added here.

## [1.7.0] – 2026-10-22

### Added
- **Match debrief, part 2 (UX-0 complete).**
  - **Full Match is one scrollable timeline** of every hand, replacing the one-hand-at-a-time dropdown. Each hand opens with a sticky divider showing that hand's hand-end verdict ("Hand 3 · Won +26 · Won, but watch one play") and a collapsible **Why?** with its key moment, then one compact line per play (who · tile · end, or *salida* / *passed* · your grade or the AI's reason — tap a line for the full reason), then the result. Your weak plays get a second line with Genín's pick and why it's better.
  - **Hand by hand** on the Overview: one row per hand with its result and verdict (including the match-ending hand, which never got a hand-end card during play); tapping a row opens that hand in the timeline.
- **Your Plays reads naturally:** "You played [6|1] on the right" / "You opened with [6|6]" / "You passed", with Genín's view underneath — "Genín agrees — Double with cover", or "Genín: [4|4] on the left — it backs your partner's suit" (the reason his tile beats yours, as in the key moments).

### Fixed
- **Spanish:**
  - The hand-end card now says **"Saliste con…"** when the moment was your salida, and "En tu jugada N tiraste…" otherwise.
  - The debrief no longer mixes in English: ends are *a la izquierda / a la derecha*, and the AI's reasons that were hard-coded English ("Only valid move", "High-confidence block…", "Supporting partner's 3s (la salida)", cerrar and darle pase reasons…) are now translated in both languages.
- The hand-end card's reason follows the current language, even if you switched languages during the hand.

### Changed (internal)
- `docs/js/ui/feedbackText.js` — shared `feedbackTexts(fb)` used by the hand-end card and the debrief; HandFeedback moment args may be nested i18n references (`{ i18n, args }`) resolved at render time.
- SmartAI's priority-shortcut reasons use new `reason.*` i18n keys. Removed the hand-selector UI and seven debrief strings nothing uses anymore.

## [1.6.0] – 2026-10-22

### Added
- **Match debrief, part 1 (UX-0): the Overview now teaches lessons instead of listing moves.**
  - **Match header** — the result and score ("Match lost 48–118 · 6 hands"), and accuracy over your *real decisions* only.
  - **Lessons from this match** — up to two recurring patterns, lesson first: the strategic dimension you gave up on at least two costly plays (e.g. *"Back your partner's suit — your partner's salida names their strong suit; keep it open so they keep playing. You missed this in 3 of your 4 costly plays (hands 1, 3, 6)."*). Ten bilingual lessons, one per scoring factor; a clean or one-off match says so instead.
  - **Top 3 key moments by impact**, not every weak play. Each leads with its lesson, says where it happened ("Hand 2 · your play 4", matching the hand-end card), shows a **mini board** — the open ends (or the empty board for a salida), your partner's, your own and the opponents' signaled suits, and the hand you held with your tile ringed red and Genín's ringed green — then explains why the other tile was stronger, with the simulated win rates at Master. At Master, moments are ranked by the simulated win-rate drop, which often disagrees with the static score gap; plays the simulation found about equally good are ranked last. In Spanish, a salida reads "Saliste con…" and any later play "Tiraste…".
- Your Plays numbers plays as "Hand N · your play M" and dims forced moves with a **Forced** badge (also in Full Match).

### Changed
- **Forced moves no longer count toward accuracy.** A play with only one legal move isn't a decision; it used to count as "optimal" and inflated the headline (in testing about a third of all tile plays were forced). This applies to the debrief, the lifetime **Genín agreement** stat and *Genín Student* badge (from now on — past totals can't be corrected), and the Claude play-style analysis.
- The four grade counters are now a compact one-row strip under the accuracy line.
- Spanish: the open ends are now *puntas* throughout (the mini board and Genín's *firme*, *darle pase* and opponent-suit explanations), as players say it.

### Fixed
- On phones, the debrief tab bar could collapse to a sliver when the content was long; the header, tabs and footer now keep their height.

### Added (internal)
- `docs/js/coach/MatchLessons.js` — `buildMatchLessons(matchHistory)` pure builder (result, decisions, patterns, ranked moments).
- `SmartAI.analyzeHumanTurn` also records `forced`, `legalMoves`, `recFactor` (the contrast factor key — language-independent, so the debrief resolves it in the current UI language), `handBefore`, and `signals` (own / partner / opponents' suits).
- `StrategicExplainer.contrastFactor()` (the key behind `explainContrast`); `MatchHistory.isForced()`; `getHumanStats()` reports `forced` separately.
- Tile rendering helpers moved from `main.js` to `docs/js/ui/dominoRender.js`, shared with the debrief.

## [1.5.1] – 2026-10-21

### Fixed
- **The match-ending hand is now counted in lifetime stats.** The engine skipped the hand-end event for the hand that ends a match, so that hand never reached Player Stats: hand counts, by-reason breakdowns, cerrado stats, and hand badges (*Cerrado!*, *Power Cerrado*, *Cerrado Master*, *Domino Master*) all missed it. A 40-match headless run showed 40 of 262 hands missing, including 26 of 127 cerrados — the match-winning cerrado is exactly the hand most likely to earn a cerrado badge. Now every hand is recorded; the match-ending one still goes straight to the match-end screen. Past matches can't be backfilled (only lifetime totals are stored).
- **Cerrado stats now say what they count.** "Team Cerrados" was counting every cerrado hand, including the opponents' closes (which were also listed under "Opp Cerrados"). It is relabeled **Cerrado Hands**, and the section adds **Team Closes** (closes by you or your partner) and **Close Win %** (how often your team's closes won). "You Closed" / "Partner Closed" are relabeled **… & Won** to match what they count, and "Opp Cerrados" becomes **Opp Closes**. The two new counters start from zero.
- Stats storage can no longer stop the app from loading: unreadable or corrupt saved stats fall back to defaults instead of throwing during startup.

### Changed (internal)
- `Game` now fires `onHandEnd` for every hand, flagging the last one `isMatchEnding: true` before `onMatchEnd`. The tournament harness inherits this, so its per-hand outputs (hand results, cerrado samples, close classification) now include match-ending hands that were previously dropped — results from earlier harness runs undercounted those hands.

## [1.5.0] – 2026-10-17

### Added
- **Score-gap mano feedback now explains *why* and *how*.** When a hand's key moment is a weaker-than-recommended play, the "Why?" detail no longer just names the better tile — it gives the strategic principle and the probability behind the AI's pick. Example: *"On your play 5 you played [6|3]; [6|5] was stronger — it backs your partner's suit. Simulating many possible opponent hands, the AI won ~58% with [6|5] vs ~41% with [6|3]."* The win-rate comparison appears at Master (from ISMCTS root stats); static difficulties show the principle alone. This replaces the old opaque "(N points more per the AI)" number, which was misleading — at Master that delta came from the static scorer, not from what actually chose the move.

  The principle comes from a **factor contrast**: the single scoring dimension on which the recommended tile most out-scores the one played (partner support, firme, darle pase, pip unloading, pace…) — an inherently positive differentiator, so the reason reads as a clean "why it was better" rather than a mixed pros-and-cons breakdown.

### Added (internal)
- `StrategicExplainer.explainContrast(recFactors, playedFactors)` — returns a short bilingual phrase naming the recommended move's strongest single advantage over the played move, or `null` when no dimension stands out. Backed by new `explain.contrast.*` i18n keys (10 factors × en/es).
- `SmartAI.analyzeHumanTurn` now captures `recReason` (via `explainContrast`), `recWinRate`, and `playedWinRate` (per-move ISMCTS win estimates) when the played move differs from the recommendation.
- `HandFeedback.scoreGapMoment` emits `coach.moment.scoreGapWhy` / `scoreGapPrinciple` / `scoreGap` by data availability.

### Fixed
- Score-gap verdicts routed correctly. The enriched `scoreGapWhy` / `scoreGapPrinciple` moments had fallen through to the "Well played" default; a weaker-than-recommended play now shows "One costly play" (lost) or "Won, but watch one play" (won).

## [1.4.1] – 2026-10-17

### Fixed
- **Spanish mano-feedback copy: "saliste" → "tiraste".** The score-gap feedback line read "En tu jugada N saliste con [ficha]" — but *salir* applies only to *la salida* (the hand's opening play); a mid-hand play is *tirar*. Now reads "En tu jugada N tiraste [ficha]".

### Changed (internal)
- Service worker `fetch` is now **network-first for navigations** (the HTML shell), cache-first for other assets — so returning users get the latest app shell on the first load instead of after a reload. `CACHE_NAME` bumped to `7fichas-v1.4.1` (it had been stale at v1.0.1 through v1.4.0, which is why the v1.4.0 shell initially did not reach installed clients). Both shipped in the v1.4.1 deploy window.

## [1.4.0] – 2026-10-16

### Added
- **Mano-level feedback — per-hand coaching at the hand-end modal.** After every hand, the result modal now shows a compact Genín coaching card: an outcome-plus-verdict line (e.g. "Won +24 · Sharp close", "Lost −8 · Missed close") with an expandable "Why?" detail. It is local and rule-based (no Claude API) — immediate, free, and complementary to the longitudinal Claude match analysis. Always on, independent of difficulty.

  The design separates **outcome** (did the team win/lose, by how much) from **process** (how good the human's decisions were given the information available), because the human is 1 of 4 players — a loss is not necessarily bad play, nor a win good. Moment selection prioritizes the **cerrar decision** (taken or declined) over the biggest score-gap play over a positive highlight.

  The cerrar feedback is **process-first**: it contrasts what the player could *infer* at the moment — the pip edge readable from observed passes/fallas, via `_estimateTeamPips` on the human's own `PlayerView` — against the ground-truth outcome. So it teaches reading the signals under uncertainty rather than hindsight-nagging: good process with a bad outcome is praised ("the decision was sound; the tiles didn't cooperate"), and a lucky win against an unclear read is gently flagged.

### Added (internal)
- `SmartAI.analyzeHumanTurn(gameState, playerIndex, playedMove)` — per-turn coaching instrumentation: the played move's static score (so different-tile plays grade by true score gap, not the old shared-value heuristic), cerrar availability/decision, and both the ground-truth cerrar counterfactual and the information-set pip edge + readable tells (opponent fallas, tiles remaining).
- `docs/js/coach/HandFeedback.js` — `buildHandFeedback(hand, data, humanSeat)` pure generator returning `{outcome, verdict, moment}` with i18n keys + positional args.
- Play records now carry `turnAnalysis`; `MatchHistory._evaluatePlay` consumes the played-move score; `Game.playTurn` forwards the analysis. New `coach.*` i18n keys (en + es).

## [1.3.0] – 2026-07-23

### Changed
- **Master is now pure ISMCTS with margin-aware reward (BACKLOG 0g.3 + 0g.4).** Through v1.2.x, the hand-coded priorities P2 (cerrar at pip advantage > threshold), P3 (high-confidence block), and P4 (early-game partner support) preempted the ISMCTS fallback. Those priorities were designed to compensate for a weaker fallback than the project now has — and measurably underperform the search. As of v1.3.0, at Master only P1 (an immediate winning move) short-circuits; every other decision, including closes, goes to ISMCTS, and terminal values blend the winner's actual point haul into the reward: `0.8·win + 0.2·(0.5 + 0.5·points/60)`, where points = losing team's remaining pips per `Rules.calculateHandResult`. Win/loss stays dominant (margin shifts a terminal value ≤ ±0.1) so the search prefers bigger hauls among near-equal win-probability lines without trading wins for points.

  The experiment sequence that got here (500-match A/Bs vs. the v1.2.x hybrid champion):
  - `reward-margin` alone (priorities intact): **exact 250/250 wash** — closes never reached the search, so the margin term had nothing to act on.
  - `pure-ismcts` (P2–P4 skipped, binary reward): **57.0% ± 4.3%** (CI 52.7–61.3%).
  - `pure-margin` (both): **58.8% ± 4.3%** (CI 54.5–63.1%, seats 58.4/59.2) → new default. Not statistically separable from pure-ismcts at N=500; chosen on trend plus principle (optimizes the points actually banked).

  Consequences at Master: the v1.1.2 `cuadrarPipThreshold` no longer gates closes (the search weighs closing moves against the sampled hidden-hand distribution directly); defensive closes and partner support emerge in-tree. **Experienced and Beginner are unchanged** — the P2–P4 code paths remain active there (`ismctsPure` gates on `difficulty === 'master'`). Genín and debrief grading inherit the new pipeline automatically (v1.2.2 precedent). Move timing: mean ~7 ms, max ~310 ms (up from ~4/75 ms — more decisions now reach the search), still invisible behind the UI thinking delay.

### Added (internal)
- `SmartAI.ismctsPure` and `ismctsRewardShaping` per-seat flags (defaults `true` / `'margin'`); `ISMCTSGameState` `rewardShaping` option.
- Harness variants: `pure-ismcts`, `pure-margin`, `reward-margin` (the 0g.3/0g.4 experiment set, now ≈ no-ops vs. the new default, kept for reproducibility), `legacy-hybrid` (restores the full v1.2.x master configuration for regression A/Bs), `reward-binary` (isolates the margin term).

## [1.2.7] – 2026-07-23

### Added (internal)
- **ISMCTS rollout-policy parameter and variants (BACKLOG 0g.2).** `ismcts()` now takes a third argument `rolloutPolicy` — `'random'` (canonical uniform rollouts, unchanged default), `'decisive'` (a rollout player one tile from domino always plays it), or `'greedy'` (decisive check + ε-greedy highest-pip shed, ε = 0.25). Per-seat `SmartAI.ismctsRolloutPolicy` flag; harness variants `rollout-decisive` / `rollout-greedy`.

### Notes — experiment results
- Both informed-rollout policies **washed** in 500-match A/Bs vs. random rollouts: decisive 49.6% ± 4.4% (CI 45.2–54.0%), greedy 48.6% ± 4.4% (CI 44.2–53.0%), both seat-balanced. No default change. This disconfirms the "rollout noise explains the 1000 ≈ 5000 iteration plateau" hypothesis: domino rollouts are short (≤ ~20 plies) and the tree covers the near horizon, so rollout informedness isn't the binding constraint. Remaining 0g leverage shifts to reward shaping (0g.3) and determinization distribution (0g.5). Variants stay in the harness for interaction tests with later 0g work.

## [1.2.6] – 2026-07-23

### Fixed
- **ISMCTS determinization silently searched with real hands ~2% of the time.** `PlayerView._sampleValidDeals` assigns unknown tiles greedily in shuffled order with no backtracking and gives up after 3 attempts per requested sample. In constrained positions every attempt can dead-end; `ISMCTSGameState.cloneAndRandomize` then kept the clone's **real hands**, so that search iteration ran with perfect information. Measured over 20 master self-play matches (1.39M determinizations): **2.06% of iterations leaked, peaking at 3.71%** in the 12–15 tiles-played bucket — precisely where affinity weights are most skewed and honest inference matters most.

  Fix: when the greedy pass comes up short, `_sampleValidDeals` now completes the missing samples with a backtracking search (`PlayerView._backtrackingDeal`): most-constrained-tiles-first (MRV) ordering with random tiebreak, affinity-weighted random holder order, backtrack on dead ends, 20k-step safety budget. The true deal is always consistent with the observed constraints, so a full assignment always exists and the sampler can no longer come up empty. Gated by `PlayerView.useSamplerBackstop` (default **on**); new harness variant `no-det-backstop` reproduces the old behavior for A/Bs. Side benefit: `_computeMcMarginals` (500-sample marginals) no longer silently under-samples constrained positions either.

  Verification: re-measurement over 20 matches / 1.52M determinizations shows **0 failures** and 0 constraint violations across all sampled deals, with no wall-time regression. 500-match A/B (champion = fixed, challenger = leaky): challenger 53.8% ± 4.4% (CI 49.4–58.2%, seat-balanced 53.6/54.0) — statistically inconclusive, trending in the *expected* direction: the old behavior was an occasional-omniscience **cheat**, so the leaky variant holds a slight edge over the honest one. The fix is locked in on correctness grounds; the delta is the measured size of the cheat, not a regression.

## [1.2.5] – 2026-06-14

### Changed
- **Debug mode now exposes the ISMCTS tree-search reasoning.** When the master fallback picks a move via Information Set MCTS, the debug log (enabled via `?debug=ai`) now renders a `🌳 ISMCTS @ N iter — root visit distribution` table showing every root-child move with its visit count, percentage of total iterations, and empirical win rate from the rollouts. A top-vs-runner-up ratio + plain-English verdict (decisive / clear / modest / close call) tells you at a glance how confident the search was. The "FALLBACK: Best combined score (1000000.0)" line previously had no indication that ISMCTS was the actual selector — it now reads as `MASTER FALLBACK: ISMCTS pick (1000 iter) — factor table below is static-scorer context`, making the chain of responsibility explicit.

### Changed (internal)
- **`ismcts()` return shape**: was `string | null` (the best move key). Now `{ bestMove: string|null, rootStats: Array<{move, visits, wins, winRate}> }`. The added stats are sorted by visits descending. The forced-single-move case returns one entry with zero visits (no search ran); the no-moves case returns an empty array.
- **`SmartAI` master fallback** attaches `ismctsStats` and `ismctsIterations` to the chosen move object, which the DEBUG_AI block in the fallback passes through to `_logDebug`. No behavior change at runtime — these fields are inert unless debug mode reads them.

## [1.2.4] – 2026-06-14

### Changed
- **Structured Claude analysis output.** The prompt now asks Claude to return its response as three explicitly delimited Markdown sections (`## What you did well`, `## Patterns to watch across hands`, `## Try this next match` — translated to `## Lo que hiciste bien`, `## Patrones para corregir`, `## Intenta esto la próxima vez` in Spanish). The DebriefUI renders these as styled `<h4>` sections with proper paragraph blocks and bold/italic emphasis, so the analysis reads as visually distinct coaching sections instead of a single block of text.
- **Per-hand recap replaces the JSON dump.** Instead of including the full play-by-play JSON in the prompt, the builder now generates a compact one-line-per-hand summary: salida (who opened and with what), the human's noteworthy plays in that hand with AI alternatives, and how the hand ended (domino / cerrar / blocked + winning team + points). Result: prompts went from ~5–8 KB of mostly noise to a few hundred tokens of strategically focused context, while giving Claude *more* signal per token. New helper: `ClaudeService._buildPerHandRecap()`.
- **Expanded terminology glossary in the prompt.** Cuban/Puerto Rican vocabulary is now defined inline at the top of the prompt (la salida, cuadrar, cerrar, domino, tranque, firme, ahorcado, darle pase, llave) so Claude can use these terms precisely instead of paraphrasing them in English.
- **More directive task instructions.** The "Try this next match" section explicitly asks for *one* concrete habit change phrased as a falsifiable rule of thumb (good: "Before playing a double, count tiles in that suit — if zero, find another move"; bad: "be careful with doubles"). The cross-hand pattern instruction was tightened: "if a mistake only happened once, it's noise, not a pattern".

### Added
- **Minimal Markdown renderer in DebriefUI** (~30 lines). Handles `## headers`, `**bold**`, `*italic*`, paragraph breaks, and single-line breaks within paragraphs. HTML is escaped first so model output cannot inject script tags.
- **CSS for the analysis sections** — accent-colored section headers with a divider rule, comfortable line height inside paragraphs, distinct emphasis colors for bold and italic. Cache-busted via `styles.css?v=38`.

### Notes
- Backwards compatible: if a future model response doesn't include any `##` headers, it just renders as styled paragraphs.

## [1.2.3] – 2026-06-12

### Changed
- **Post-match Claude analysis prompt rewritten.** The prompt sent to Claude for the play-style analysis had been unchanged since v1.0.x — it described the AI as a 10-factor heuristic scorer with no awareness of priorities, calibration, firme strategy, the cuadrar pip-advantage threshold, or ISMCTS. Rewrite:
  - **AI-context section** at the top explains the master decision pipeline (P1/P2/P3 priorities, the cuadrar threshold of +5 with its noise-floor rationale, the 10-factor scorer with v1.1.0 firme A+B1+C logic, Platt-calibrated probabilities, ISMCTS @ 1000 iterations in the fallback). When the AI's recommendation looks counter-intuitive at the single-play level, Claude now has the context to explain *why* (tree-search saw a distribution outcome the static principles can't see).
  - **Balanced highlights**: the prompt now surfaces up to 3 *optimal/good* plays alongside the mistakes, so the analysis can call out strengths concretely instead of reading as a critique. New `MatchHistory.getHighlightMoments(limit)` API.
  - **Cross-hand pattern directive**: the task instructions explicitly ask for recurring patterns across hands rather than one-off mistakes ("if a mistake only happened once, it's noise, not a pattern").
  - **JSON guidance**: the full match-data JSON is still included as reference but the prompt now directs Claude to *focus on the Strengths and Weaknesses sections* and treat the JSON only as quotable evidence, not as something to summarize.
  - **Conversational tone**: replaces the rigid "Provide a 2-3 paragraph analysis" with three short conversational paragraphs (strengths / cross-hand patterns / one concrete next-match improvement), styled as a coach speaking to a student.

- **Worker model upgraded to Claude Sonnet 4.6** (was Haiku 4.5). The longitudinal-pattern analysis the new prompt asks for benefits noticeably from Sonnet's reasoning depth. Cost per analysis is small either way (cents per match). Requires redeploy of the `domino-api` Worker (`npm run deploy` from `~/Documents/Claude-code-projects/domino-api`).

### Notes
- A "structured output + per-hand drill-down" follow-up is queued in BACKLOG (Medium) — that's the deeper polish on top of v1.2.3's prompt rework.

## [1.2.2] – 2026-06-12

### Fixed
- **Genín advice now reflects the latest AI logic.** `SmartAI.getRecommendation()` (called by Genín and by the post-move debrief evaluation) had been a parallel, simpler code path that only ran the 10-factor static `scoreMove()` — no priorities, no Monte Carlo lookahead, no ISMCTS. Mario observed this as Genín being "very focused on single plays rather than the longitudinal game", which was accurate by construction: no lookahead or priorities were running.

  As of v1.2.2, `getRecommendation` delegates to `chooseMove`, so Genín now benefits from the full master pipeline: priorities (P1 winning, P2 high-confidence cuadrar, P3 partner support), the calibrated 10-factor scoring with firme strategy and `cuadrarPipThreshold = 5`, and ISMCTS tree search at 1000 iterations in the fallback path. Player 0 defaults to master in the `SmartAI` constructor and `main.js` does not override it, so the human's own advice has always been "what would master do" — that's now actually master-quality.

  Two side effects worth knowing:
  - Genín may return slightly different recommendations on repeated clicks at the same position (ISMCTS has rollout / determinization variance). The moves are comparable in strength; not the same.
  - Post-match debrief grading shifts: the "AI recommendation" column now benchmarks against the master ISMCTS pick instead of the static-score top. Historical matches are unaffected (their snapshots are stored at play time), but new matches will grade against the stronger benchmark.

### Documentation
- **README** Genín section now explicitly documents that as of v1.2.2 advice goes through the master decision pipeline (priorities + scoring + ISMCTS).

## [1.2.1] – 2026-06-12

### Fixed
- **Master-level freeze on the first non-forced turn.** In v1.2.0, the ISMCTS branch bumped its chosen move's `finalScore` to `Infinity` so the subsequent sort would put it first. Production main.js then sets `randomizeTolerance = 5` for master, which feeds into a filter `topScore − finalScore <= tol`. For the ISMCTS pick that's `Infinity − Infinity = NaN`, and `NaN <= 5` is **false** — the chosen move gets excluded from its own randomization band, the band becomes empty, `band[Math.floor(Math.random() * 0)]` returns `undefined`, and `bestMove.score` throws `TypeError: undefined is not an object`.

  The harness self-play tests didn't catch this because `setupMatch` leaves `randomizeTolerance = 0`, which short-circuits the randomization branch entirely.

  Fix: bump the ISMCTS-picked move to `1e6` (a large finite value safely above any realistic static score, which is in the ±200 range) instead of `Infinity`. The arithmetic `1e6 − 1e6 = 0` is well-defined, the chosen move makes it into the band, randomization picks it deterministically (the band collapses to one move), and the rest of the fallback path completes normally. Verified with a master-difficulty + `randomizeTolerance = 5` integration script that mirrors the production main.js setup.

## [1.2.0] – 2026-06-12

### Added
- **ISMCTS-powered Master difficulty (backlog item 0f).** At Master, the AI's fallback decision path is now an Information Set Monte Carlo Tree Search (Cowling, Powley, Whitehouse — IEEE TCIAIG 2012) at 1000 iterations per move, replacing the previous static-score + Monte Carlo blend. New modules: `docs/js/ai/ISMCTSEvaluator.js` (algorithm core, near line-for-line port of the canonical Cowling et al. Python reference) and `docs/js/ai/ISMCTSGameState.js` (adapter wrapping `GameState`/`Chain`/`Hand` with the ISMCTS interface; determinization delegates to `PlayerView._sampleValidDeals(1)`).
  - 500-match A/B vs. the prior Master configuration: **63.4% ± 4.2% (CI 59.2–67.6%)** at 1000 iterations, with healthy seat balance (64.4 / 62.4). Equivalent results at 5000 iterations (65.6% in the parallel 500-match run); 1000 chosen for ~3.5× lower latency. Mean wall time per AI move ~4 ms; max ~75 ms — imperceptible behind the UI's existing AI thinking delay.
  - Algorithm summary: each iteration *determinizes* (samples one possible hidden-state consistent with everything the observer has seen), descends the tree with UCB1, expands one new child, plays a random rollout to terminal, backpropagates wins/visits. The most-visited move at the root is chosen.

### Changed
- **Difficulty ladder rewired.** **Master** now uses ISMCTS in the fallback (above). **Experienced** now uses the *default* adaptive Monte Carlo blend (depth 1–6, samples 30–100) — i.e. the configuration that was Master in v1.1.x. The previous "experienced → light MC" override (`maxDepth: 3, maxSamples: 50`) was dropped: Experienced is now the strongest *rule-based* configuration the project has shipped.
- **Beginner** unchanged.
- **`SmartAI.useISMCTS[]` per-seat flag removed** — Master enables ISMCTS unconditionally based on `difficulties[playerIndex] === 'master'`.
- **At Master, the existing `randomizeTolerance = 5` becomes a no-op** because ISMCTS sets `finalScore = Infinity` on its chosen move, collapsing the "within 5 of top" set to that single move. ISMCTS already has stochasticity from random rollouts and determinization, and the most-visited-root pick is itself an ensemble across thousands of sampled hidden states — so the AI doesn't become brittlely deterministic. Adding randomness among ISMCTS top-N picks is queued as a possible follow-up if needed.

### Documentation
- **README.md** rewritten for v1.2.0: file tree adds `ISMCTSEvaluator.js` / `ISMCTSGameState.js`; the difficulty ladder table contrasts MC-blend (Experienced) vs ISMCTS (Master) fallbacks; AI Decision Flow diagram updated; the long-standing 9-vs-10 scoring-table inconsistency fixed (Opponent Suit Avoidance row added); new "Information Set Monte Carlo Tree Search (Master Fallback)" section with full attribution to Cowling/Powley/Whitehouse (DOI link, paper citation), pointers to the canonical Python reference (`~/Documents/Claude-code-projects/ISMCTS-Dominoes/president/framework.py`), and acknowledgment of [isaacbuckman/Dominoes](https://github.com/isaacbuckman/Dominoes) (4-person partnership ISMCTS adaptation) and [angeris/DominAI](https://github.com/angeris/DominAI) (Negamax + PIMC/IMS alternative we considered).
- **BACKLOG item 0f** moved to `## ✅ Shipped` (v1.2.0).
- **`docs/DESIGN.md`** — the v1.1.2 design doc for item 0f remains as-is; it accurately documents the implementation approach that shipped.

## [1.1.2] – 2026-06-09

### Fixed
- **AI takes bad offensive cuadrar decisions.** The trigger in `_findHighConfidenceBlock` was `pipAdvantage > 0` — any positive estimated pip advantage would fire an offensive close. New `--pip-accuracy` instrumentation in the harness measured the underlying pip-advantage estimator: **RMSE ≈ 9.3 pips, false-profitable rate 24.9%** (1 in 4 times the AI said "closing is profitable" the actual pip-advantage was zero or negative). The threshold was a knife-edge against a noisy signal. Mario observed the failure in real play: partner created a cuadrar that lost the cerrar by 35 points despite the AI estimating a positive pip advantage.

  Fix: introduced per-seat `cuadrarPipThreshold`, default 5. Offensive cuadrar now requires the estimate to exceed the noise floor before firing. Measured impact at threshold 5 over 200 matches (`--all-variant cuadrar-thresh-5 --instrument`):
  - Offensive cuadrar volume dropped 15× (37.6% of closes → 2.4%)
  - **Offensive cerrado win rate rose 90% → 100%**
  - Mean pip margin on winning closes rose +12.6 → +20.8
  - Total closed hands fell ~16% (more games now end via domino instead of premature close)

  500-match win-rate A/B: 51.4% (CI 47.0–55.8%) — slightly positive trend, consistent with the established self-play pattern that move-quality fixes don't move symmetric win rate but do produce real-world correctness gains.

### Added
- **`--pip-accuracy` mode in the tournament harness.** At each `chooseMove`, snapshots the AI's `_estimateTeamPips.pipAdvantage` and compares against ground truth computed directly from `state.hands`. Reports mean signed error, RMSE, sign-mismatch rate, and false-profitable rate, bucketed by tiles played. Used to fit the v1.1.2 threshold; will inform any future cuadrar / pip-estimation work.

## [1.1.1] – 2026-06-09

### Fixed
- **Tile-probability calibration drift.** Measurement under backlog item 0c (300 matches, 7.44M predictions) showed `PlayerView.getProbability` was systematically under-confident across the 50–90% range (+0.02 drift per bin, monotone, well above sampling noise) and slightly over-confident in the 10–30% range. Fit a Platt-scaling recalibration in logit space — `P_cal = σ(1.10·logit(P_raw) + 0.04)` — and applied it as a thin post-hoc layer at the end of `PlayerView.getProbability`. Verification with `--all-variant calibrate --prob-accuracy` over 200 matches: max bin drift dropped from +0.023 to +0.008, and the 50–90% range mean drift went from +0.022 to −0.002. Win-rate A/B over 500 matches was neutral (49.2% ± 4.4%, CI 44.8–53.6%) — locked in on the same correctness-fix precedent as v1.1.0's accurate-firme and accurate-dominance. Constants a, b should be re-fit if `HandTracker`, `PlayerView` affinities, or MC sampling change meaningfully (use `tools/tournament.js --all-variant ... --prob-accuracy`).

### Added
- **`--prob-accuracy` mode in the AI tournament harness** (backlog item 0c, phase 1). Snapshots every `PlayerView`'s belief about who holds each unplayed, not-own tile before each `chooseMove`. Scores Brier and log-loss against ground truth from `state.hands`, bucketed by tiles-played (0–3, 4–7, …, 24–27) and partner-vs-opponent, plus a 10-bin calibration curve. Used to validate v1.1.1 calibration; will drive future inference work (item 0c phases 2–3 + item 0d).

### Notes on 0c phase 1
- Overall Brier 0.207; sharpens monotonically from 0.220 (early game) to 0.155 (very late) — a ~30% reduction across the hand. Inference *does* improve with information, primarily in the mid-late game (tiles 12+).
- Partner and opponent predictions are statistically indistinguishable at scale.
- 57% of all predictions land in the 30–40% "weak evidence" bin (3 candidates, near 1/3 base rate). Sharper inference signals would push more predictions out of this bin — that's where future Brier gains live.

## [1.1.0] – 2026-05-28

### Added
- **AI firme strategy.** `firmeProtection` now evaluates three move-effect signals beyond preserve/spend:
  - Bonus for moves that newly expose a latent firme on the new open end (you already hold every remaining V-tile, you're just turning the chain to show V).
  - Penalty for moves that play your *last* V-tile when an opponent likely holds every other unplayed V-tile — by playing it you'd hand them a firme on V.
  - Partner-leading damper: when your partner is the overall leader (fewest tiles), the preserve bonus is scaled down by P(partner can play the other end) — i.e. hoarding a firme costs less when partner can keep the chain alive, more when partner is blocked on the other side.
- **Master-AI move randomization.** Expert-level AI players now pick uniformly among moves within 5 score points of the best instead of always selecting the single top move. Reduces predictability against humans at no measured self-play cost (500-match A/B: 48.8% ± 4.4%).
- **AI tournament harness** (`tools/tournament.js`). Headless Node CLI runs N AI-vs-AI matches and reports per-team / per-seat stats, decision-priority breakdown, scoring-factor histogram, score-margin distribution, and closing-effectiveness analysis. Supports `--ab --variant NAME` Champion-vs-Challenger testing with 95% confidence intervals (challenger team alternates each match to cancel seat bias), `--all-variant` for measuring a change in isolation, and `--instrument` for full decision telemetry. Added a root `package.json` (`type: module`) so `docs/js` loads as ES modules under Node; browsers and the deployed static site are unaffected.
- **SmartAI `onDecision` instrumentation hook.** Optional callback emitting a structured per-move record (priority taken, score margin, dominant factor, block type, certainty, etc.). Default null — no production overhead when nothing is listening.
- **Decision-flexibility metric** in the harness instrumentation: counts what fraction of fallback decisions have ≥2 moves within 5/10 score points of the top.

### Fixed
- **Firme detection off-by-one.** `getRemainingInSuit()` counts suit *faces* (a played double counts as 2), so once V|V is played it under-reports the unplayed V-tile count by 1. Firme detection compared face count against a hand-tile count, producing both false negatives (missing a real firme after the double is played) and false positives (claiming a firme when an opponent still holds a V-tile). Added `getRemainingTilesInSuit()` and wired firme detection through it. Confirmed non-regressive in a 500-match A/B (48.8% ± 4.4%, seats 122/122).
- **`suitDominance` factor inherited the same bug** in its denominator: `(myTeamCount − oppCount) / remaining × 50`, where the numerator was in tile units but the denominator was face count. Migrated to `getRemainingTilesInSuit`. Confirmed non-regressive in a separate 500-match A/B (49.6% ± 4.4%).
- **Claude API model.** The Cloudflare Worker proxy was pinned to `claude-3-haiku-20240307`, which Anthropic has retired. Post-game play-style analysis returned `not_found_error` on every call. Updated the Worker to `claude-haiku-4-5-20251001` and redeployed.
- **Claude API error surfacing.** `ClaudeService.analyzePlayStyle` only checked `data.message`, so an Anthropic error envelope (`{ type: 'error', error: { message } }`) was missed and reported to the user as the generic "Unexpected response format". Now reads `data.error.message` so the real cause (e.g. retired-model) reaches the UI and the console.

### Changed
- **`firmeProtection` factor structure** internally split into `preserveScore` (existing spend/preserve + new latent-firme creation bonus) and `oppPenalty` (new opp-firme trigger). Only `preserveScore` is damped by the partner-leading override; handing an opponent firme is bad regardless of partner state.

### Documentation
- **`BACKLOG.md`** updated with the harness/A-B capability writeup, the closing-effectiveness findings (offensive cuadrar ~90% win rate, defensive ~44% by design, incidental ~57%), and the meta-finding that move-quality tweaks consistently wash out in symmetric self-play.
- **`CHANGELOG.md`** introduced (this file) per `VERSIONING.md` procedure.
- **`VERSION`** file introduced at project root, single-string SemVer.

### Notes on AI-strength experiments
Eight tuning variants were measured this release (`mc-pass`, `no-def-close`, `def-close-1`, `pip-close`, `lookahead2`, `rand5`/`rand10`, `accurate-firme`, `accurate-dominance`, `firme-strategy`). All ranged 47.8–51.3% over 500–1500 matches — within or right at the edge of noise. Two patterns:
1. Move-quality calibration tweaks do not move symmetric self-play win rate. The static scorer is well-balanced.
2. The exploitable gap appears to be AI determinism, not scoring. `rand5` shipped on that basis.

The firme-strategy variant is locked in even though its self-play impact is neutral: the encoded reasoning (your three notions) is strategically correct, and self-play is the wrong yardstick for changes that target *human* play patterns.

---

## [1.0.5] – 2026-05-23

### Added
- **Team-Contextual Play Inference (backlog 0b).** End-choice inference now interprets each play in the context of team strategy rather than as an isolated event: playing on the partner-suit end is the expected team move and carries little information, while playing *against* the partner-suit end is surprising and updates the unchosen-end suit-probability more strongly. Drives `SmartAI.analyzePlayChoice` → `PlayerView.applyAffinitySignal`. Cuadrar plays now amplify the upward affinity for the squared value and override `signaledSuits`.

## [1.0.4] – 2026-04-18

### Added
- **Smarter cerrar AI.** Cerrar (closing) decisions improved by tracking the outcome of each close attempt (`SmartAI.cerrarLog`) and feeding it back into the decision criteria. Cerrar-log dev diagnostic added for offline analysis.

### Fixed
- **Match-end modal touch bleed-through on iPad.** Modal could appear with a touch already registered, causing immediate dismissal. Now the `New Match` button locks for 2.5s after the modal appears, and an explicit button press is required to start a new game.
- **Cerrar log missing match-ending hands.** The final hand of a match wasn't being recorded in the cerrar diagnostics.

## [1.0.3] – 2026-03-03

### Added
- **Configurable AI difficulty levels.** Per-seat difficulty selector (beginner / hard / master), wired through `SmartAI.difficulties` and persisted in settings.

### Fixed
- Cerrado badge condition.

## [1.0.1] – 2026-03-03

### Changed
- Skip the AI thinking delay when a player has only one tile left — the move is forced and the deliberation indicator is misleading.

## [1.0.0] – 2026-03-02

### Added
- **PWA support — installable on iPhone and Android.** Added `manifest.json`, `service-worker.js` (cache-first for static assets), iOS-friendly icons (192/512/apple-touch). The site is now installable from Safari/Chrome with "Add to Home Screen": app icon, full-screen launch (no browser chrome), works offline, localStorage persists.

## [0.4.6] – 2026-03-02

### Changed
- **Fixed chain position / stable tile layout.** Start tile (la salida) pinned to the horizontal center of the table at all times. Left arm folds upward above the anchor row, right arm folds downward below it; each continuation row uses the full container width. L-shaped turn connectors indicate where each arm wraps at the wall. `Chain.firstTileIndex` tracks the split point between left arm, start tile, and right arm. Pip flip logic preserves connecting-pip alignment after each wall turn.

## [0.4.5] – 2026-02-17

### Added
- Opponent suit avoidance factor (`factors.oppSuitAvoidance`) — penalize moves that leave end values in opponents' signaled suits.
- Cuadrar vs. cerrar distinction in the AI's strategic vocabulary.
- Mexican domino terminology surfaced in the explainer and translations.

## [0.4.4] – 2026-02-17

### Added
- **Affinity-weighted Monte Carlo sampling.** MC deal sampling now weights tile assignments by `PlayerView` Bayesian affinities so simulated deals respect inferred suit preferences.
- **Firme advice from Genín** — coaching text identifies firme situations and explains spend vs preserve choices.
- **Partner-support rework** — Priority 3 (early-game partner support) now uses the affinity-weighted view rather than raw HandTracker.

## [0.4.3] – 2026-02-16

### Added
- Enriched advice detail for Genín — richer per-move explanations including factor attribution and traditional terminology.

## [0.4.2] – 2026-02-12

### Fixed
- Probability engine bugs surfaced by the accuracy analyzer.

### Added
- Probability accuracy analyzer continues from v0.4.1.

## [0.4.1] – 2026-02-12

### Added
- **Probability accuracy analyzer with Brier scoring.** Debug-mode tool that captures probability snapshots before each play, compares to ground truth at hand-end, and reports Brier scores per factor. Useful for diagnosing where the inference layer is over- or under-confident.

## [0.4.0] – 2026-02-11

### Added
- **Per-player probability views with Bayesian play-pattern inference.** Introduced `PlayerView` so each computer player has its own perspective on the game: knows own tiles exactly, doesn't know other players' tiles, and tracks Bayesian suit affinities from observed plays (salida, end choices, cuadrar). Replaces direct `HandTracker` access in `SmartAI.scoreMove` with `activeView`-aware probability lookups.

## [0.3.6] – 2026-02-11

### Added
- Pulsing pass badge on player position when they pass on a suit.
- Debug-mode probability tables (enabled with `?debug=ai`) showing per-player suit-count estimates and Bayesian affinities.

## [0.3.5] – 2026-02-11

### Changed
- Pass events now visually prominent — pass badge animation and log color updates.

## [0.3.4] – 2026-02-11

### Fixed
- Suit-signal detection (`signaledSuits`) and `suitDominance` double-counting when the same tile contributed to both teams' counts.

## [0.3.3] – 2026-02-11

### Added
- Team-aware suit dominance — `suitDominance` factor uses team totals instead of self-only.

### Fixed
- Pip column display in debug tables.

## [0.3.2] – 2026-02-11

### Added
- **Firme protection scoring factor** introduced (`factors.firmeProtection`). Initial implementation: spend penalty / preserve bonus on current open-end firmes. Detection uses `getRemainingInSuit` (face-count); the off-by-one when V|V has been played wasn't recognized until v1.1.0.

## [0.3.1] – 2026-02-10

### Fixed
- Partner-support inference — `signaledSuits` for the partner now correctly reflects their opening play.

## [0.3.0] – 2026-02-09

### Changed
- **Rebrand to 7 Fichas with EN/ES language support.** Renamed from "Domino Advisor" to "7 Fichas". Full i18n system with ~250 translation keys across English and Spanish, language toggle in header, browser-language auto-detection with localStorage persistence. Traditional domino terminology preserved (tranque, cerró, dominó). All UI elements, game messages, modals translated.
- **Genín mascot** — doodle-style illustration introduced as the coaching persona. Four poses (thinking / questioning / advising / celebrating) used in debrief, quiz, help, and match-win contexts. Introduces himself as "your domino coach" in the help modal.

## [0.3] – 2026-01-31

### Added
- **Probability-based AI decision-making.** `HandTracker` with Bayesian probability calculations: `getProbability(player, tile)`, `getPassProbability(player, value)`, `getBlockingProbability(player, v1, v2)`. Priority-override system in `SmartAI`:
  - Priority 1: winning move (domino)
  - Priority 2: high-confidence blocking (cuadrar with P > 0.7)
  - Priority 3: partner support in the first 8 plays
  - Fallback: weighted scoring across factors
- Fixes "mata la mano" failure where pip management overrode partner support.

## [0.2.1] – 2026-02-01

### Changed
- **Mobile viewport improvements.** Responsive layout for phones (480px) and very small screens (360px). Smaller dominoes on chain and hand, horizontal scrolling for hand tiles, 44px-minimum touch targets, full-width modal buttons, scrollable debrief tabs, compact table layout, responsive tilesPerRow based on screen width. L-shaped turn connectors with arrows indicating chain flow direction.

## [Pre-0.2.1] – January 2026

The following capabilities shipped before the changelog existed (drawn from the BACKLOG's prior `Completed Features` entries; specific versions not recorded in git):

### Added
- **User manual / help modal** — in-app `?` button in the header opens a modal with game overview, how-to-play, scoring rules, feature explanations (Quiz, Attribution, Debrief), and beginner strategy tips.
- **Player color coding & tile attribution** — four distinct player colors (You cyan, Opp 1 coral, Partner green, Opp 2 orange). Toggle to show who played each tile on the chain; subtle glow on attributed tiles; player indicator dots with initials (Y, 1, P, 2); color legend; log colors matched.
- **Hand prediction tracking & quiz mode** — `HandTracker.js` for probability tracking; quiz modal to test prediction skills; Predictions tab in debrief showing accuracy trends; localStorage persistence for quiz history.

---

*Earlier history (v0.1.x and pre-rebrand "Domino Advisor" work) lives only in git commit history.*
