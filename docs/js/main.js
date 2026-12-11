import { Game } from './engine/Game.js';
import { GameState } from './models/GameState.js';
import { aiName } from './models/aiNames.js';
import { SmartAI } from './ai/SmartAI.js';
import { HandTracker } from './ai/HandTracker.js';
import { PlayerView, WITHHELD_DOUBLE } from './ai/PlayerView.js';
import { measureSignal } from './ai/SignalProfile.js';
import { DebriefUI } from './ui/DebriefUI.js';
import { SettingsUI } from './ui/SettingsUI.js';
import { StatsUI } from './ui/StatsUI.js';
import { BadgeToast } from './ui/BadgeToast.js';
import { PlayerStats } from './stats/PlayerStats.js';
import { StatsSync } from './stats/StatsSync.js';
import { BadgeSystem } from './stats/BadgeSystem.js';
import { QuizStorage } from './services/QuizStorage.js';
import { StorageService } from './stats/StorageService.js';
import { GameLogStore, serializeMatch } from './stats/GameLogStore.js';
import { Rules } from './engine/Rules.js';
import { Tile } from './models/Tile.js';
import { Hand } from './models/Hand.js';
import { ProbabilityAnalyzer } from './ai/ProbabilityAnalyzer.js';
import { buildHandFeedback } from './coach/HandFeedback.js';
import { feedbackTexts } from './ui/feedbackText.js';
import { isCapicu, matchHighlights } from './coach/MatchMoments.js';
import { PIP_POSITIONS, createDominoElement, createDominoFromTile } from './ui/dominoRender.js';
import { t, i18n } from './i18n/i18n.js';
import { aboutPlayer } from './i18n/aboutPlayer.js';
import { RemoteGame } from './multiplayer/RemoteGame.js';
import { MultiplayerSession } from './multiplayer/MultiplayerSession.js';
import { LobbyUI } from './ui/LobbyUI.js';
import { ChatUI } from './ui/ChatUI.js';
import { HelpUI } from './ui/HelpUI.js';
import { TipsUI } from './ui/TipsUI.js';
import { GlossaryUI } from './ui/GlossaryUI.js';
import { AnalyzerUI } from './ui/AnalyzerUI.js';
import { SuggestUI } from './ui/SuggestUI.js';
import { SuggestionsAdminUI } from './ui/SuggestionsAdminUI.js';
import { REACTIONS, reactionText } from './multiplayer/reactions.js';
import { passedNumbers, initialMemoryAids } from './ui/passMarks.js';

// Memory aids switch, saved per device ('1' on, '0' off)
const MEMORY_AIDS_KEY = '7fichas_memory_aids';

// Check for debug mode via URL parameter (?debug=ai)
const DEBUG_AI = new URLSearchParams(window.location.search).get('debug') === 'ai';

/**
 * Create mini face-down tiles to show tile count
 */
function createTileCountDisplay(count, orientation = 'horizontal') {
    const container = document.createElement('div');
    container.className = `tile-count ${orientation}`;

    // Show up to 7 mini tiles, or a badge if many
    if (count <= 7) {
        for (let i = 0; i < count; i++) {
            const miniTile = document.createElement('div');
            miniTile.className = 'mini-tile';
            container.appendChild(miniTile);
        }
    } else {
        const badge = document.createElement('div');
        badge.className = 'tile-count-badge';
        badge.textContent = count;
        container.appendChild(badge);
    }

    return container;
}

/**
 * Main UI Controller for Domino Advisor
 */
class DominoApp {
    constructor() {
        // Multiplayer when the page was opened with an invite link (…/?room=CODE);
        // otherwise single player, exactly as before.
        this.roomCode = MultiplayerSession.roomFromUrl();
        this.multiplayer = null;
        this.game = this.roomCode ? new RemoteGame() : new Game();
        this.ai = new SmartAI();
        this.handTracker = new HandTracker();
        this.quizStorage = new QuizStorage();

        // Connect HandTracker to SmartAI for probability-based decisions
        this.ai.setHandTracker(this.handTracker);

        // Create per-player probability views with Bayesian suit affinity inference
        this.playerViews = [0, 1, 2, 3].map(i => new PlayerView(i, this.handTracker));
        this.ai.setPlayerViews(this.playerViews);
        // A person may keep a double on purpose where the AI wouldn't, so the
        // views read your doubles through their own table (docs/DESIGN.md 0i).
        // At a table with friends that is every seat a person sits in
        // (_applyTableLabels).
        for (const view of this.playerViews) view.setHumanSeats([0]);

        // Your style (Stats → Your signals): every view hears every suit
        // signal, so view 0's listener catches yours once. They are measured
        // after the play is applied (_trackPlay) and count when the hand ends.
        this._styleQueue = [];
        this._styleSignals = [];
        this._styleSkipHand = false;
        this.playerViews[0].onSignal = (player, suit, type) => {
            if (player === 0 && !this._styleSkipHand) this._styleQueue.push({ suit, type });
        };

        // Probability accuracy analyzer (debug mode only)
        this.probAnalyzer = DEBUG_AI ? new ProbabilityAnalyzer(this.playerViews) : null;

        this.selectedTile = null;

        // Quiz state
        this.quizTargetPlayer = null;
        this.quizSelectedTiles = new Set();

        // Memory aids (tile tint by player + pass marks); set from the saved choice in the switch's setup
        this.memoryAids = false;

        // Advice bubble state
        this.adviceBubbleVisible = false;

        // UI modules
        this.debriefUI = new DebriefUI();
        this.settingsUI = new SettingsUI();
        this.playerStats = new PlayerStats();
        this.playerStats.load();
        // One record across this person's devices, once they link them (Stats screen).
        this.statsSync = new StatsSync();
        this.playerStats.attachSync?.(this.statsSync);
        this.badgeSystem = new BadgeSystem();
        this.badgeToast = new BadgeToast();
        this.statsUI = new StatsUI(this.playerStats, this.statsSync);

        this.initElements();
        this.initEventHandlers();
        this.initGameCallbacks();
        this.initUIModules();
        this.initQuizElements();
        this._initStatsSync();

        this.lobbyUI = new LobbyUI(this);
        document.getElementById('mp-btn')?.addEventListener('click', () =>
            (this.multiplayer ? this.lobbyUI.openRoom() : this.lobbyUI.openEntry()));
        if (this.roomCode) this._startMultiplayer();
    }

    // ==================== Multiplayer (docs/MULTIPLAYER.md) ====================

    /** Connect to the room in the URL and adapt the table to remote play. @private */
    _startMultiplayer() {
        const s = new MultiplayerSession(this.roomCode, this.game);
        this.multiplayer = s;
        document.body.classList.add('multiplayer');
        this.newGameBtn.removeAttribute('data-i18n');
        this.newGameBtn.textContent = t('mp.roomBtn');
        // After a match the debrief's button is Rematch (everyone taps it; the room
        // deals when all have). Back on the match-end card, waiting for the others.
        this.debriefRematchBtn = document.getElementById('debrief-new-match-btn');
        this.debriefRematchBtn?.removeAttribute('data-i18n');
        this.debriefUI.onNewMatch = () => {
            s.rematch();
            this.messageBox.classList.add('visible');
            this.modalOverlay.classList.add('visible');
            this._renderRematchState();
        };
        this._initReactions();
        this.chatUI = new ChatUI(this, s);
        s.onChat = (lines, opts) => this.chatUI.receive(lines, opts);

        s.onLobby = () => {
            this.lobbyUI.render();
            this._applyTableLabels();
            this._renderRematchState();
            this._updateTurnTimer();
        };
        s.onReaction = (msg) => this._showReaction(msg);
        s.onStatus = () => { if (this.lobbyUI.isOpen()) this.lobbyUI.render(); };
        s.onError = (code) => this.log(t('mp.error', code), 'system');
        this.game.onBeforePlay = (tile) => this._checkSlamCondition(tile);
        this.game.onNewHand = (info) => this._onRemoteHand(info);
        this.game.onThinking = (seat) => (seat === null ? this.hideThinkingIndicator() : this.showThinkingIndicator(seat));
        i18n.onLanguageChange(() => {
            this.newGameBtn.textContent = t('mp.roomBtn');
            this._renderReactionPalette();
            this._renderRematchState();
            this._applyTableLabels();
        });

        this.lobbyUI.openRoom();
        if (MultiplayerSession.savedName) s.connect();
    }

    /**
     * Show a seat's name on the table and on the Quiz target buttons; null puts
     * back the role label ("Opp 1"), which then follows the language. @private
     */
    _setSeatName(local, name) {
        const els = [this.playerNames[local], document.querySelector(`.target-btn[data-player="${local}"]`)];
        for (const el of els) {
            if (!el) continue;
            if (el.dataset.i18nOrig === undefined) el.dataset.i18nOrig = el.getAttribute('data-i18n') || '';
            if (name) {
                el.removeAttribute('data-i18n');
                el.textContent = name;
            } else if (el.dataset.i18nOrig) {
                el.setAttribute('data-i18n', el.dataset.i18nOrig);
                el.textContent = t(el.dataset.i18nOrig);
            }
        }
    }

    /** Single player: each AI seat goes by its level's name (models/aiNames.js). @private */
    _applySoloNames() {
        if (this.multiplayer || this.roomCode) return;
        const saved = StorageService.get('7fichas_difficulty') || {};
        const levels = [null, saved.opp1 || 'master', saved.partner || 'master', saved.opp2 || 'master'];
        const names = levels.map((level, seat) => (seat === 0 ? null : aiName(level, seat)));
        for (let seat = 1; seat < 4; seat++) {
            this._setSeatName(seat, names[seat]);
            const inSettings = document.getElementById(`diff-name-${seat}`);
            if (inSettings) inSettings.textContent = names[seat];
        }
        GameState.nameOverrides = names;
    }

    /** Names and AI-level badges at each seat, from your point of view. @private */
    _applyTableLabels() {
        const lobby = this.multiplayer?.lobby;
        if (!lobby) return;
        const me = this.multiplayer.mySeat() ?? 0;
        const names = [null, null, null, null];
        for (let local = 0; local < 4; local++) {
            const seat = lobby.seats[(local + me) % 4];
            if (local !== 0 && seat.kind === 'human') names[local] = seat.name;
            // An AI seat is named by its level and the room's seat, the same for everyone.
            if (local !== 0 && seat.kind === 'ai') names[local] = aiName(seat.level, (local + me) % 4);
            if (local !== 0) this._setSeatName(local, names[local]);
            const badge = document.getElementById(`diff-badge-${local}`);
            if (badge) {
                if (seat.kind === 'ai') {
                    badge.textContent = t(`settings.difficulty.${seat.level}`);
                    badge.className = `diff-badge diff-badge-${seat.level}`;
                    badge.style.display = '';
                } else {
                    badge.style.display = 'none';
                }
            }
        }
        GameState.nameOverrides = names;
        // Genín reads a friend's doubles as a person's, an AI seat's as the AI's.
        const humans = [0, 1, 2, 3].filter(local => lobby.seats[(local + me) % 4].kind === 'human');
        for (const view of this.playerViews) view.setHumanSeats(humans);
    }

    /** A hand (or match) started or resumed in the room. @private */
    _onRemoteHand(info) {
        this._turnAdvice = null;
        this.messageBox.classList.remove('visible');
        this.modalOverlay.classList.remove('visible');
        if (info.newMatch) {
            this.clearLog();
            this.log(t('log.newMatch'), 'system');
            this.playerStats.resetMatchSession();
            this.continueBtn.style.display = '';
            this.continueBtn.textContent = t('btn.continue');
            this.continueBtn.disabled = false;
            this.reviewBtn.style.display = 'none';
            this.debriefUI.hide();
        } else if (!info.resumed) {
            this.logHandSeparator();
        }
        this.ai.resetForNewHand();
        const state = this.game.getState();
        // Genín starts from your hand as dealt; on a reconnect mid-hand, that is the
        // tiles you hold plus the ones you've played, and he relearns the plays so far.
        const plays = info.resumed ? (this.game.getMatchHistory().currentHand?.plays || []) : [];
        const dealt = new Hand();
        for (const tile of state.hands[0].getTiles()) dealt.add(tile);
        for (const p of plays) if (p.player === 0 && p.tile) dealt.add(p.tile);
        this.handTracker.initHand(dealt);
        for (let i = 0; i < 4; i++) {
            this.playerViews[i].resetAffinities();
            this.playerViews[i].initOwnHand(i === 0 ? dealt : state.hands[i]);
        }
        // A hand resumed mid-way can't be measured fairly (its plays are replayed
        // against today's hand), so it doesn't count toward your style.
        this._startStyleHand(!!info.resumed);
        for (const p of plays) {
            const ends = p.stateSnapshot?.chainSize ? [p.stateSnapshot.leftEnd, p.stateSnapshot.rightEnd] : [null, null];
            if (p.tile) this._trackPlay(p.player, p.tile, p.end, ...ends);
            else this._trackPass(p.player, ...ends);
        }
        if (info.newMatch && info.isFirstHand) {
            this.log(aboutPlayer('log.starterHasDouble', info.starter), 'system');
        }
        // Back to the table — a new hand, or a reconnect mid-hand (reload / lost signal).
        if (this.lobbyUI.isOpen()) this.lobbyUI.close();
        this.updateUI(state);
    }

    /** Rematch buttons (match-end card, debrief): tap once, then wait for the others. @private */
    _renderRematchState() {
        const s = this.multiplayer;
        if (!s || this.game.getState().gamePhase !== 'matchOver') return;
        const waiting = s.rematchWaitingFor();
        const tapped = !waiting.some(x => x.playerId === s.playerId);
        const label = tapped ? t('mp.rematchWaiting', waiting.map(x => x.name).join(', ')) : t('mp.rematch');
        for (const btn of [this.continueBtn, this.debriefRematchBtn]) {
            if (!btn) continue;
            btn.textContent = label;
            btn.disabled = tapped;
        }
    }

    // ---- Quick reactions: fixed emojis and phrases, shown by the sender's seat

    _initReactions() {
        this.reactBtn = document.getElementById('react-btn');
        this.reactPalette = document.getElementById('react-palette');
        this.reactChoices = document.getElementById('react-choices');
        if (!this.reactBtn || !this.reactPalette || !this.reactChoices) return;
        this._renderReactionPalette();
        this.reactBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this._toggleReactionPalette(this.reactPalette.hidden);
        });
        this.reactPalette.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-reaction]');
            if (!btn) return;
            this.multiplayer?.react(btn.dataset.reaction);
            this._toggleReactionPalette(false);
            // The room drops reactions closer than 1.5 s apart; match it here.
            this.reactBtn.disabled = true;
            setTimeout(() => { this.reactBtn.disabled = false; }, 1500);
        });
        document.addEventListener('click', (e) => {
            if (!this.reactPalette.hidden && !this.reactPalette.contains(e.target)) this._toggleReactionPalette(false);
        });
    }

    _renderReactionPalette() {
        if (!this.reactChoices) return;
        this.reactChoices.innerHTML = REACTIONS.map(r =>
            `<button type="button" role="menuitem" class="react-choice${r.emoji ? ' emoji' : ''}" data-reaction="${r.id}">${reactionText(r.id)}</button>`
        ).join('');
        this.reactBtn?.setAttribute('aria-label', t('mp.react'));
    }

    _toggleReactionPalette(open) {
        this.reactPalette.hidden = !open;
        this.reactBtn.setAttribute('aria-expanded', String(open));
    }

    /** A reaction from the room: a bubble by the sender's seat, and a line in the log. @private */
    _showReaction({ seat, id }) {
        const me = this.multiplayer?.mySeat();
        const text = reactionText(id);
        if (me === null || me === undefined || !text) return;
        const local = (seat - me + 4) % 4;
        this._seatBubble(local, text, REACTIONS.find(r => r.id === id)?.emoji ? 'emoji' : '', 3000);
        this.log(`${GameState.getPlayerName(local)}: ${text}`, `player-${local} reaction-entry`);
    }

    /** A chat line said now: a bubble by the sender's seat (5 s), and a line in the log. @private */
    _showChat({ seat, name, text }) {
        const me = this.multiplayer?.mySeat();
        const local = seat !== null && me !== null && me !== undefined ? (seat - me + 4) % 4 : null;
        if (local !== null) this._seatBubble(local, text, 'chat', 5000);
        // Someone without a seat (a full table) shows by the name they chose.
        const who = local !== null ? GameState.getPlayerName(local) : name;
        this.log(`${who}: ${text}`, local !== null ? `player-${local} chat-entry` : 'chat-entry');
    }

    /** A bubble by a seat (local index), replacing the one there; gone after `ms`. @private */
    _seatBubble(local, text, kind, ms) {
        const info = document.getElementById(`player-${local}-name`)?.parentElement;
        if (!info) return;
        info.querySelector('.reaction-bubble')?.remove();
        const bubble = document.createElement('div');
        bubble.className = `reaction-bubble${kind ? ` ${kind}` : ''}`;
        bubble.textContent = text;
        info.appendChild(bubble);
        setTimeout(() => bubble.remove(), ms);
    }

    // ---- Turn timer (host setting): a countdown on the seat whose turn it is, then a
    // nudge. Nothing is played for anyone. Each screen counts from when the turn shows
    // there (after the AI's paced moves), so it never eats into anyone's time.

    _updateTurnTimer() {
        const s = this.multiplayer;
        const secs = s?.lobby?.turnTimer || 0;
        const st = this.game.getState();
        const hand = this.game.getMatchHistory().currentHand;
        const settled = !this.game.running && this.game.queue.length === 0;
        const seat = st.gamePhase === 'playing' && settled ? st.currentPlayer : null;
        const human = seat !== null && s?.lobby?.seats[this.game.toServer(seat)]?.kind === 'human';
        const key = secs && human && hand ? `${this.game.matchNumber}:${hand.handNumber}:${hand.plays.length}:${secs}` : null;
        if (key === this._timerKey) return;
        this._timerKey = key;
        this._clearTurnTimer();
        if (!key) return;
        const info = document.getElementById(`player-${seat}-name`)?.parentElement;
        if (!info) return;
        const chip = document.createElement('div');
        chip.className = 'turn-timer';
        info.appendChild(chip);
        const deadline = Date.now() + secs * 1000;
        const tick = () => {
            const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
            chip.textContent = left ? `0:${String(left).padStart(2, '0')}` : `⏰ ${t('mp.timeUp')}`;
            chip.classList.toggle('low', left > 0 && left <= 10);
            if (!left) {
                chip.classList.add('up');
                if (seat === 0) this.handContainer?.closest('.hand-area')?.classList.add('time-up');
                clearInterval(this._timerInterval);
            }
        };
        tick();
        this._timerInterval = setInterval(tick, 250);
    }

    _clearTurnTimer() {
        clearInterval(this._timerInterval);
        document.querySelectorAll('.turn-timer').forEach(el => el.remove());
        document.querySelector('.hand-area.time-up')?.classList.remove('time-up');
    }

    initElements() {
        // Score elements
        this.teamAScore = document.getElementById('team-a-score');
        this.teamBScore = document.getElementById('team-b-score');

        // Player name elements
        this.playerNames = [
            document.getElementById('player-0-name'),
            document.getElementById('player-1-name'),
            document.getElementById('player-2-name'),
            document.getElementById('player-3-name')
        ];

        // Numbers each player has passed on this hand, kept by their seat
        this.passMarks = [0, 1, 2, 3].map(i => document.getElementById(`pass-marks-${i}`));

        // Player tile count containers
        this.playerTiles = [
            null, // Player 0's tiles shown in hand area
            document.getElementById('player-1-tiles'),
            document.getElementById('player-2-tiles'),
            document.getElementById('player-3-tiles')
        ];

        // Chain display
        this.chainContainer = document.getElementById('chain');
        this.emptyMessage = document.getElementById('empty-message');
        this.openEndsDisplay = document.getElementById('open-ends');

        // Hand display
        this.handContainer = document.getElementById('hand');
        this.handCount = document.getElementById('hand-count');

        // Buttons
        this.newGameBtn = document.getElementById('new-game-btn');
        this.quizBtn = document.getElementById('quiz-btn');
        this.passBtn = document.getElementById('pass-btn');

        // End selection modal
        this.endSelection = document.getElementById('end-selection');
        this.modalOverlay = document.getElementById('modal-overlay');
        this.leftEndBtn = document.getElementById('left-end-btn');
        this.rightEndBtn = document.getElementById('right-end-btn');
        this.cancelEndBtn = document.getElementById('cancel-end-btn');

        // Message box
        this.messageBox = document.getElementById('message-box');
        this.messageTitle = document.getElementById('message-title');
        this.messageText = document.getElementById('message-text');
        this.messageGenin = document.getElementById('message-genin');
        this.matchHighlight = document.getElementById('match-highlight');
        this.momentBanner = document.getElementById('moment-banner');
        this.continueBtn = document.getElementById('continue-btn');
        this.reviewBtn = document.getElementById('review-btn');
        // Mano-level feedback card (per-hand coaching)
        this.messageFeedback = document.getElementById('message-feedback');
        this.feedbackVerdict = document.getElementById('feedback-verdict');
        this.feedbackWhy = document.getElementById('feedback-why');
        this.feedbackDetail = document.getElementById('feedback-detail');
        if (this.feedbackWhy) {
            this.feedbackWhy.addEventListener('click', () => this._toggleFeedbackDetail());
        }

        // Log
        this.logContainer = document.getElementById('log');

        // Attribution toggle
        this.attributionToggle = document.getElementById('attribution-toggle');
        this.playerLegend = document.getElementById('player-legend');

        // Genín advice
        this.geninAdviceContainer = document.getElementById('genin-advice-container');
        this.geninAdviceBtn = document.getElementById('genin-advice-btn');
        this.geninSpeechBubble = document.getElementById('genin-speech-bubble');
        this.speechDomino = document.getElementById('speech-domino');
        this.speechEnd = document.getElementById('speech-end');
        this.speechReason = document.getElementById('speech-reason');
        this.speechDetail = document.getElementById('speech-detail');
        this.speechAvatar = document.getElementById('speech-avatar');
    }

    initUIModules() {
        // Initialize settings UI
        this.settingsUI.init();

        // Apply persisted AI difficulty settings.
        // Master-level AIs also randomize among near-equal moves (within 5 score
        // points) so they're less predictable to human opponents. This is free
        // in self-play (see tools/tournament.js rand5 A/B) but removes the fixed
        // patterns a human can learn and exploit.
        const applyDifficulty = (playerIndex, level) => {
            this.ai.setDifficulty(playerIndex, level);
            this.ai.randomizeTolerance[playerIndex] = (level === 'master') ? 5 : 0;
        };
        const savedDiff = StorageService.get('7fichas_difficulty') || { opp1: 'master', partner: 'master', opp2: 'master' };
        applyDifficulty(1, savedDiff.opp1);
        applyDifficulty(2, savedDiff.partner || 'master');
        applyDifficulty(3, savedDiff.opp2);
        this.settingsUI.onDifficultyChange = (playerIndex, level) => {
            applyDifficulty(playerIndex, level);
            this._applySoloNames(); // a new level is a different player
        };
        this._applySoloNames();

        // Initialize stats UI
        this.statsUI.init();

        // Initialize debrief UI
        this.debriefUI.init();
        this.debriefUI.onNewMatch = () => this.startNewGame();

        // Pass quiz storage and hand tracker to debrief UI
        this.debriefUI.quizStorage = this.quizStorage;
        this.debriefUI.handTracker = this.handTracker;
        // Debrief → Analyze: the position analyzer, with who at the table is a person
        // (Genín reads a person's withheld doubles differently from an AI seat's).
        this.debriefUI.analyzer = new AnalyzerUI();
        this.debriefUI.getHumanSeats = () => [0, 1, 2, 3]
            .filter(p => this.playerViews[0].withheldDouble[p] === WITHHELD_DOUBLE.human);

        // Initialize help modal handlers
        this.helpUI = new HelpUI();

        // Step-by-step tips (the 💡 in the header turns them on or off)
        this.tipsUI = new TipsUI(this);

        // Glossary tooltips: the table's words (salida, cuadrar, firme…) in game text
        this.glossaryUI = new GlossaryUI(this);

        // Suggestions & bugs: the 💬 button and form, and the admin inbox (from Settings)
        this.suggestUI = new SuggestUI({ getContext: () => this._suggestContext() });
        this.inboxUI = new SuggestionsAdminUI({ onOpen: () => this.settingsUI.hide() });

        // Initialize language toggle
        this._initLanguageToggle();

        // Update DOM with current language
        i18n.updateDOM();

        // Listen for language changes to update dynamic content
        i18n.onLanguageChange(() => {
            this._updateLanguageToggle();
            this.settingsUI.refreshBadges();
            this.hideAdviceBubble();
            // Re-render chain if game is active (for open ends text)
            const state = this.game.getState();
            if (state && state.chain) {
                this.updateOpenEnds(state.chain);
            }
            this.updatePassMarks();
            this.updateQuizSelectionCount();
        });
    }

    /**
     * What goes with a suggestion: the screen the player is on (the topmost open
     * window, else where the match stands) and the AI levels. Plain English
     * labels — they are read by the organizers, not shown to the player. @private
     */
    _suggestContext() {
        const open = (id) => document.getElementById(id)?.classList.contains('visible');
        const phase = this.game.getState()?.gamePhase;
        const windows = [['help-modal', 'help'], ['inbox-modal', 'inbox'], ['stats-modal', 'stats'], ['mp-modal', 'room'],
            ['settings-modal', 'settings'], ['debrief-modal', 'debrief'], ['quiz-modal', 'quiz'],
            ['message-box', phase === 'matchOver' ? 'match end' : 'hand end']];
        const screen = windows.find(([id]) => open(id))?.[1]
            || { waiting: 'start', playing: 'hand', handOver: 'between hands', matchOver: 'match over' }[phase] || 'table';

        const seats = ['opp1', 'partner', 'opp2'];
        let levels;
        const lobby = this.multiplayer?.lobby;
        if (lobby) {
            const me = this.multiplayer.mySeat() ?? 0;
            levels = seats.map((_, i) => { const x = lobby.seats[(i + 1 + me) % 4]; return x.kind === 'ai' ? x.level : x.kind; });
        } else {
            const saved = StorageService.get('7fichas_difficulty') || {};
            levels = seats.map(seat => saved[seat] || 'master');
        }
        const difficulty = seats.map((seat, i) => `${seat} ${levels[i]}`).join(' · ');
        return { screen, difficulty: this.multiplayer ? `friends · ${difficulty}` : difficulty };
    }

    _initLanguageToggle() {
        const langToggle = document.getElementById('lang-toggle');
        if (langToggle) {
            langToggle.addEventListener('click', () => {
                i18n.toggleLanguage();
            });
        }
        this._updateLanguageToggle();
    }

    _updateLanguageToggle() {
        const currentLang = i18n.getLanguage();
        document.querySelectorAll('.lang-option').forEach(el => {
            const lang = el.getAttribute('data-lang');
            el.classList.toggle('active', lang === currentLang);
        });
    }


    initQuizElements() {
        // Quiz modal elements
        this.quizModal = document.getElementById('quiz-modal');
        this.quizOverlay = document.getElementById('quiz-overlay');
        this.closeQuizBtn = document.getElementById('close-quiz-btn');
        this.quizContext = document.getElementById('quiz-context');
        this.quizTileGrid = document.getElementById('quiz-tile-grid');
        // "Selected: 2 / 5 tiles", written whole (a translated template can't hold the number spans)
        this.quizSelection = document.getElementById('quiz-selection');
        this.quizTargetTiles = 7;
        this.submitQuizBtn = document.getElementById('submit-quiz-btn');
        this.skipQuizBtn = document.getElementById('skip-quiz-btn');
        this.quizResult = document.getElementById('quiz-result');
        this.quizScoreValue = document.getElementById('quiz-score-value');
        this.quizBreakdown = document.getElementById('quiz-breakdown');
        this.quizDoneBtn = document.getElementById('quiz-done-btn');
        this.targetBtns = document.querySelectorAll('.target-btn');

        // Quiz event handlers
        if (this.quizBtn) {
            this.quizBtn.addEventListener('click', () => this.showQuizModal());
        }

        if (this.closeQuizBtn) {
            this.closeQuizBtn.addEventListener('click', () => this.hideQuizModal());
        }

        if (this.quizOverlay) {
            this.quizOverlay.addEventListener('click', () => this.hideQuizModal());
        }

        if (this.skipQuizBtn) {
            this.skipQuizBtn.addEventListener('click', () => this.hideQuizModal());
        }

        if (this.submitQuizBtn) {
            this.submitQuizBtn.addEventListener('click', () => this.submitQuiz());
        }

        if (this.quizDoneBtn) {
            this.quizDoneBtn.addEventListener('click', () => this.hideQuizModal());
        }

        // Target player selection
        this.targetBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const player = parseInt(btn.dataset.player, 10);
                this.selectQuizTarget(player);
            });
        });
    }

    initEventHandlers() {
        this.newGameBtn.addEventListener('click', () => this.startNewGame());
        this.passBtn.addEventListener('click', () => this.handlePass());

        this.leftEndBtn.addEventListener('click', () => this.playSelectedTile('left'));
        this.rightEndBtn.addEventListener('click', () => this.playSelectedTile('right'));
        this.cancelEndBtn.addEventListener('click', () => this.cancelSelection());

        this.continueBtn.addEventListener('click', () => this.handleContinue());
        this.reviewBtn.addEventListener('click', () => this.showDebrief());

        // Genín advice button
        if (this.geninAdviceBtn) {
            this.geninAdviceBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleAdviceBubble();
            });
        }

        // Dismiss advice bubble on outside click
        document.addEventListener('click', (e) => {
            if (this.adviceBubbleVisible &&
                !this.geninSpeechBubble.contains(e.target) &&
                !this.geninAdviceBtn.contains(e.target)) {
                this.hideAdviceBubble();
            }
        });

        // Memory aids: one switch for the tile tint (who played each tile) and the pass marks.
        // Kept per device; starts on for a new player, off on a device that has already played.
        if (this.attributionToggle) {
            let saved = null;
            try { saved = localStorage.getItem(MEMORY_AIDS_KEY); } catch { /* storage blocked */ }
            this._setMemoryAids(initialMemoryAids(saved, this.playerStats.get()));
            this.attributionToggle.addEventListener('change', () => {
                this._setMemoryAids(this.attributionToggle.checked);
                try { localStorage.setItem(MEMORY_AIDS_KEY, this.memoryAids ? '1' : '0'); } catch { /* per session only */ }
            });
        }
    }

    /** Turn the memory aids on or off: the switch, the color legend, the chain tint and the pass marks. */
    _setMemoryAids(on) {
        this.memoryAids = !!on;
        if (this.attributionToggle) this.attributionToggle.checked = this.memoryAids;
        if (this.playerLegend) this.playerLegend.style.display = this.memoryAids ? 'flex' : 'none';
        const state = this.game?.getState();
        if (state && state.chain) this.renderChain(state.chain);
        this.updatePassMarks();
    }

    updateQuizButton() {
        const state = this.game.getState();
        // Enable quiz button during gameplay (after at least one play)
        const canQuiz = !this.multiplayer && state.gamePhase === 'playing' && !state.chain.isEmpty();
        if (this.quizBtn) {
            this.quizBtn.disabled = !canQuiz;
        }
    }

    initGameCallbacks() {
        this.game.onStateChange = (state) => this.updateUI(state);

        this.game.onPlay = (data) => {
            let msg;
            if (data.openEndsBefore) {
                const { left, right } = data.openEndsBefore;
                if (left === right) {
                    msg = aboutPlayer('log.playsOpen', data.player, data.tile.toString(), left);
                } else {
                    msg = aboutPlayer('log.playsEnds', data.player, data.tile.toString(), left, right);
                }
            } else {
                msg = aboutPlayer('log.plays', data.player, data.tile.toString());
            }
            this.log(msg, `player-${data.player}`);

            // Capture probability snapshot BEFORE updates (debug mode)
            if (this.probAnalyzer) {
                const end = data.openEndsBefore ? data.end[0].toUpperCase() : '';
                const event = `${GameState.getPlayerName(data.player)}: ${data.tile.toString()}${end ? '→' + end : ''}`;
                this.probAnalyzer.captureSnapshot(this.game.getState(), event, data.player, data.tile);
            }

            this._trackPlay(data.player, data.tile, data.end,
                data.openEndsBefore?.left ?? null, data.openEndsBefore?.right ?? null);

            // Update quiz button state
            this.updateQuizButton();
        };

        this.game.onPass = (data) => {
            const state = this.game.getState();
            const leftEnd = state.chain.leftEnd;
            const rightEnd = state.chain.rightEnd;
            this.log(aboutPlayer('log.passes', data.player, leftEnd, rightEnd), `player-${data.player} pass-entry`);

            // Show pass badge on the player's position
            this.showPassBadge(data.player);

            // Capture probability snapshot BEFORE updates (debug mode)
            if (this.probAnalyzer) {
                const event = `${GameState.getPlayerName(data.player)}: pass`;
                this.probAnalyzer.captureSnapshot(this.game.getState(), event, data.player, null);
            }

            this._trackPass(data.player, leftEnd, rightEnd);
        };

        this.game.onHandEnd = (data) => {
            // Table effect for how the hand ended (capicú / cerrado / domino).
            // Must run now: the engine re-renders right after this callback.
            this._prepareHandEndEffect(data);
            // Analyze probability accuracy before showing results (debug mode)
            if (this.probAnalyzer) {
                this.probAnalyzer.analyzeAndLog(this.game.getState().hands);
            }
            // Your signals from this hand; the hand is over, so they count.
            const styleSignals = this._styleSkipHand ? [] : this._styleSignals;
            this._styleSignals = [];
            // Hold the modal so the table effect has time to play
            const delay = this._handEndDelay(data.reason);
            setTimeout(() => {
                // Record stats for every hand — including the match-ending one,
                // which gets no hand-end modal. This timer was queued before
                // onMatchEnd's (same delay), so hand stats land before match stats.
                this._recordHandStats(data, styleSignals);
                // The match-ending hand goes straight to the match-end message
                // (with the Review Game button) instead of the hand-end modal.
                if (data.isMatchEnding || this.game.getState().gamePhase === 'matchOver') return;
                this.showHandEndMessage(data);
            }, delay);
        };

        this.game.onMatchEnd = (data) => {
            // Delay the modal so the table effect finishes and the touch event that
            // played the tile clears before the modal appears (prevents an accidental
            // "New Match" tap on iPad). Same delay as onHandEnd, whose timer must
            // fire first so the final hand's stats land before the match's.
            const delay = this._handEndDelay(data.reason);
            setTimeout(() => {
                // If the match ended on a cerrar hand, showHandEndMessage (which
                // normally finalizes it) was skipped, so finalize the pending
                // cerrar decision here instead
                if (this.ai._pendingCerrar) {
                    const state = this.game.getState();
                    const hands = state.hands;
                    const team0Pips = hands[0].pipCount() + hands[2].pipCount();
                    const team1Pips = hands[1].pipCount() + hands[3].pipCount();
                    const points = data.winner === 0 ? team1Pips : team0Pips;
                    this.ai.finalizeCerrarOutcome({ winningTeam: data.winner, points }, hands);
                }
                if (this.probAnalyzer) this.probAnalyzer.logMatchSummary();
                this.ai.logCerrarSummary();
                this.showMatchEndMessage(data);
            }, delay);
        };

        this.game.onError = (msg) => {
            console.error('Game error:', msg);
            this.log(t('log.error', msg), 'system');
        };
    }

    /** What Genín and the AI learn from a play (suits, passes, probabilities). @private */
    _trackPlay(player, tile, end, leftEnd, rightEnd) {
        // AI tracking (suit counts, play choice inference)
        this.ai.recordPlay(player, tile, end, leftEnd, rightEnd);
        // Hand tracker (probability tracking)
        this.handTracker.recordPlay(player, tile);
        // All player views (Bayesian affinity updates)
        for (const view of this.playerViews) {
            view.recordPlayObservation(player, tile, end, leftEnd, rightEnd);
        }
        if (this._styleQueue.length) this._measureStyleSignals();
    }

    /** Measure your queued suit signals against public information (Stats → Your signals). @private */
    _measureStyleSignals() {
        const hand = this.game.getState().hands[0].getTiles();
        const unplayed = this.handTracker.allTiles.filter(t => this.handTracker.knownLocations.get(t.toKey()) !== 'played');
        for (const { suit, type } of this._styleQueue) {
            this._styleSignals.push({ type, ...measureSignal(hand, suit, unplayed, this.handTracker.deadSuits[0]) });
        }
        this._styleQueue = [];
    }

    /** A new hand: your signals start over; `skip` leaves this hand out. @private */
    _startStyleHand(skip = false) {
        this._styleQueue = [];
        this._styleSignals = [];
        this._styleSkipHand = skip;
    }

    /** What Genín and the AI learn from a pass (inferred dead suits). @private */
    _trackPass(player, leftEnd, rightEnd) {
        this.ai.recordPass(player, leftEnd, rightEnd);
        this.handTracker.recordPass(player, leftEnd, rightEnd);
    }

    startNewGame() {
        if (this.multiplayer) { this.lobbyUI.openRoom(); return; }
        this._turnAdvice = null;
        // Restore button states that may have been changed by the match-end modal
        this.continueBtn.style.display = '';
        this.continueBtn.textContent = t('btn.continue');
        this.continueBtn.disabled = false;
        this.reviewBtn.style.display = 'none';
        this.newGameBtn.disabled = false;

        this.clearLog();
        this.hideThinkingIndicator();
        this.log(t('log.newMatch'), 'system');
        this.ai.resetForNewHand();
        if (this.probAnalyzer) this.probAnalyzer.resetMatch();
        this.playerStats.resetMatchSession();
        this.game.newMatch();

        // Initialize hand tracker with human's hand
        const state = this.game.getState();
        this.handTracker.initHand(state.hands[0]);

        // Initialize per-player views with each player's hand
        for (let i = 0; i < 4; i++) {
            this.playerViews[i].resetAffinities();
            this.playerViews[i].initOwnHand(state.hands[i]);
        }
        this._startStyleHand();

        this.log(aboutPlayer('log.starterHasDouble', state.currentPlayer), 'system');

        this.updateQuizButton();

        if (!this.game.isHumanTurn()) {
            this.scheduleAITurn();
        }
    }

    updateUI(state) {
        if (this.multiplayer) this._updateTurnTimer();
        // While a hand is being played the tiles fill the bottom of the screen: no 💬 there.
        document.body.classList.toggle('in-hand', state.gamePhase === 'playing');
        // Update scores
        this.teamAScore.textContent = state.scores.match[0];
        this.teamBScore.textContent = state.scores.match[1];

        // Update player names (highlight current player)
        for (let i = 0; i < 4; i++) {
            const nameEl = this.playerNames[i];
            nameEl.classList.toggle('current-turn', state.currentPlayer === i && state.gamePhase === 'playing');
        }

        // Update other players' tile counts
        this.updatePlayerTileCounts(state);

        // Numbers each player has passed on, by their seat
        this.updatePassMarks();

        // Update chain display
        this.renderChain(state.chain);

        // Update open ends indicator
        this.updateOpenEnds(state.chain);

        // Update hand display
        this.renderHand(state);

        // Update pass button
        const canPass = state.currentPlayer === 0 && state.gamePhase === 'playing' && this.game.mustPass();
        this.passBtn.disabled = !canPass;

        // Update Genín advice visibility
        this.updateGeninAdviceVisibility(state);
    }

    updatePlayerTileCounts(state) {
        // Update tile counts for players 1, 2, 3 (opponents and partner)
        for (let i = 1; i <= 3; i++) {
            const container = this.playerTiles[i];
            if (!container) continue;

            const count = state.hands[i].size();
            container.innerHTML = '';

            const orientation = (i === 1 || i === 3) ? 'vertical' : 'horizontal';
            const display = createTileCountDisplay(count, orientation);
            container.appendChild(display);
        }

        // Update hand count for player 0
        this.handCount.textContent = `(${state.hands[0].size()} ${t('hand.tiles')})`;
    }

    _buildDominoEl(pt, flip = false) {
        const isDouble = pt.tile.isDouble();
        const orientation = isDouble ? 'vertical' : 'horizontal';
        let leftVal = pt.leftValue;
        let rightVal = pt.rightValue;
        if (flip && !isDouble) { leftVal = pt.rightValue; rightVal = pt.leftValue; }
        const domino = createDominoElement(leftVal, rightVal, orientation, isDouble);
        if (this.memoryAids && pt.playedBy !== undefined && pt.playedBy >= 0) {
            domino.classList.add('show-player', `played-by-${pt.playedBy}`);
            const indicator = document.createElement('div');
            indicator.className = `player-indicator player-${pt.playedBy}`;
            const initials = [
                t('attribution.initials.you'), t('attribution.initials.opp1'),
                t('attribution.initials.partner'), t('attribution.initials.opp2')
            ];
            indicator.textContent = initials[pt.playedBy];
            domino.appendChild(indicator);
        }
        if (this._slamTile && pt.tile === this._slamTile) {
            domino.classList.add('tile-slam');
            if (this._slamClass) domino.classList.add(this._slamClass);
            this._slamTile = null;
            this._slamClass = null;
        }
        // Mark the two puntas (the chain's outermost tiles) for end effects.
        if (this._chainEnds && (pt === this._chainEnds[0] || pt === this._chainEnds[1])) {
            domino.dataset.end = 'true';
        }
        return domino;
    }

    _checkSlamCondition(tile) {
        const state = this.game.getState();
        const hand = state.hands[state.currentPlayer];
        const lastTile = hand.size() === 1;
        if (tile.isDoubleSix() || lastTile) {
            this._slamTile = tile;
            // Glow in the player's team color: cyan for yours, red for the opponents.
            this._slamClass = `slam-team-${GameState.getTeam(state.currentPlayer)}`;
        }
        // Capicú: the winning tile joins two different puntas. Checked here,
        // before the tile is placed, while the puntas are still the old ones.
        this._capicu = lastTile && isCapicu(tile, state.chain.leftEnd, state.chain.rightEnd);
    }

    /**
     * Set up the table effect for a hand that just ended (UX-A). Called from
     * onHandEnd, before the engine's state-change render, so renderChain applies it.
     * @private
     */
    _prepareHandEndEffect(data) {
        const capicu = this._capicu;
        this._capicu = false;
        if (data.reason === 'domino') {
            if (capicu) {
                this._slamClass = 'slam-gold';
                this._chainEffect = 'ends-gold';
                this._showMomentBanner(t('moment.capicu'), 'gold');
            }
        } else if (data.reason === 'closed' && data.closingPlayer != null) {
            const team = GameState.getTeam(data.closingPlayer);
            const plays = this.game.getMatchHistory()?.currentHand?.plays || [];
            const closing = [...plays].reverse().find(p => p.tile);
            if (closing) {
                this._slamTile = closing.tile;
                this._slamClass = `slam-team-${team}`;
            }
            this._chainEffect = `ends-team-${team}`;
            this._showMomentBanner(t('moment.cerrado', this.game.getState().chain.leftEnd), `team-${team}`);
        }
    }

    /** Pause before the end-of-hand / end-of-match modal so the table effect plays. @private */
    _handEndDelay(reason) {
        if (reason === 'domino') return 1800;
        if (reason === 'closed') return 1500;
        return 0;
    }

    /** Brief banner over the table (capicú, cerrado). @private */
    _showMomentBanner(text, variant) {
        const el = this.momentBanner;
        if (!el) return;
        el.textContent = text;
        el.className = `moment-banner ${variant}`;
        void el.offsetWidth; // restart the animation if a banner is already showing
        el.classList.add('visible');
        clearTimeout(this._bannerTimer);
        this._bannerTimer = setTimeout(() => {
            el.classList.remove('visible');
            el.textContent = ''; // don't leave stale text for screen readers
        }, 1700);
    }

    renderChain(chain) {
        this.chainContainer.innerHTML = '';

        if (chain.isEmpty()) {
            const msg = document.createElement('div');
            msg.className = 'empty-table-message';
            msg.textContent = t('table.waiting');
            msg.style.color = 'rgba(255,255,255,0.5)';
            this.chainContainer.appendChild(msg);
            return;
        }

        const placedTiles = chain.getPlacedTiles();
        this._chainEnds = [placedTiles[0], placedTiles[placedTiles.length - 1]];
        const F = chain.firstTileIndex;
        const tilesPerRow = this._calculateTilesPerRow();
        const halfCap = Math.floor((tilesPerRow - 1) / 2); // arm slots in 3-col anchor row
        const contCap = tilesPerRow;                        // slots in full-width cont rows

        // leftArm[0] = tile immediately left of start; [1] = next outward, etc.
        const leftArm  = placedTiles.slice(0, F).reverse();
        const startPt  = placedTiles[F];
        const rightArm = placedTiles.slice(F + 1);

        const chainDiv = document.createElement('div');
        chainDiv.className = 'chain';

        // --- Anchor row: [left-arm tail | start tile | right-arm tail] ---
        const anchorRow = document.createElement('div');
        anchorRow.className = 'chain-paired-row';

        const leftCell = document.createElement('div');
        leftCell.className = 'chain-left-cell'; // CSS default: flex-end (toward center)
        [...leftArm.slice(0, halfCap)].reverse()
            .forEach(pt => leftCell.appendChild(this._buildDominoEl(pt, false)));

        const centerCell = document.createElement('div');
        centerCell.className = 'chain-start-cell';
        centerCell.appendChild(this._buildDominoEl(startPt, false));

        const rightCell = document.createElement('div');
        rightCell.className = 'chain-right-cell'; // CSS default: flex-start (toward center)
        rightArm.slice(0, halfCap)
            .forEach(pt => rightCell.appendChild(this._buildDominoEl(pt, false)));

        anchorRow.appendChild(leftCell);
        anchorRow.appendChild(centerCell);
        anchorRow.appendChild(rightCell);
        chainDiv.appendChild(anchorRow);

        // --- Left arm continuation rows (fold UPWARD above anchor) ---
        // la=1,3,… start at LEFT wall (flex-start, forward display, flip=true)
        // la=2,4,… start at RIGHT wall (flex-end, reversed display, flip=false)
        // Connector between anchor and la=1 is at LEFT wall; between la=1 and la=2 at RIGHT wall.
        // Each pair is prepended so la=1 ends up just above anchor, la=N at the very top.
        for (let la = 1; ; la++) {
            const start = halfCap + (la - 1) * contCap;
            const slice = leftArm.slice(start, start + contCap);
            if (slice.length === 0) break;

            const flip    = (la % 2 === 1);
            const justify = (la % 2 === 1) ? 'flex-start' : 'flex-end';
            const display = (la % 2 === 1) ? [...slice] : [...slice].reverse();
            const connSide = (la % 2 === 1) ? 'left' : 'right';

            const connEl = this._buildConnectorRow(connSide);
            const rowEl = document.createElement('div');
            rowEl.className = 'chain-cont-row';
            rowEl.style.justifyContent = justify;
            display.forEach(pt => rowEl.appendChild(this._buildDominoEl(pt, flip)));

            // prepend connEl then rowEl → rowEl lands above connEl in DOM
            chainDiv.prepend(connEl);
            chainDiv.prepend(rowEl);
        }

        // --- Right arm continuation rows (fold DOWNWARD below anchor) ---
        // ra=1,3,… start at RIGHT wall (flex-end, reversed display, flip=true)
        // ra=2,4,… start at LEFT wall (flex-start, forward display, flip=false)
        // Connector between anchor and ra=1 is at RIGHT wall; between ra=1 and ra=2 at LEFT wall.
        for (let ra = 1; ; ra++) {
            const start = halfCap + (ra - 1) * contCap;
            const slice = rightArm.slice(start, start + contCap);
            if (slice.length === 0) break;

            const flip    = (ra % 2 === 1);
            const justify = (ra % 2 === 1) ? 'flex-end' : 'flex-start';
            const display = (ra % 2 === 1) ? [...slice].reverse() : [...slice];
            const connSide = (ra % 2 === 1) ? 'right' : 'left';

            const connEl = this._buildConnectorRow(connSide);
            const rowEl = document.createElement('div');
            rowEl.className = 'chain-cont-row';
            rowEl.style.justifyContent = justify;
            display.forEach(pt => rowEl.appendChild(this._buildDominoEl(pt, flip)));

            chainDiv.appendChild(connEl);
            chainDiv.appendChild(rowEl);
        }

        this.chainContainer.appendChild(chainDiv);
        this._chainEnds = null;
        if (this._chainEffect) {
            chainDiv.querySelectorAll('[data-end]').forEach(el => el.classList.add('end-glow', this._chainEffect));
            this._chainEffect = null;
        }
    }

    _buildConnectorRow(side) {
        const el = document.createElement('div');
        el.className = 'chain-cont-connector';
        el.style.justifyContent = (side === 'left') ? 'flex-start' : 'flex-end';
        const cls = (side === 'left') ? 'chain-turn left-side' : 'chain-turn';
        el.innerHTML = `<div class="${cls}"><div class="turn-connector"></div></div>`;
        return el;
    }

    /**
     * Calculate optimal tiles per row based on available screen width.
     * @returns {number} Number of tiles that fit per row
     */
    _calculateTilesPerRow() {
        const screenWidth = window.innerWidth;

        // Tile widths at different breakpoints (matching CSS)
        // Desktop: 56px tile + 2px gap = 58px per tile
        // Mobile (<=480px): 44px tile + 2px gap = 46px per tile
        // Very small (<=360px): 38px tile + 2px gap = 40px per tile

        // Chain container has padding and is inside the table grid
        // Table has border (12px desktop, 8px mobile) and side columns (60px desktop, 45px mobile)
        // Rough available width = screenWidth - 2*border - 2*sideColumn - 2*padding

        if (screenWidth <= 360) {
            // Very small screens: ~40px per tile, available ~200px
            return 4;
        } else if (screenWidth <= 480) {
            // Mobile: ~46px per tile, available ~280px
            return 5;
        } else if (screenWidth <= 600) {
            // Small tablet: ~50px per tile
            return 6;
        } else if (screenWidth <= 800) {
            // Tablet
            return 7;
        } else {
            // Desktop
            return 8;
        }
    }

    updateOpenEnds(chain) {
        if (chain.isEmpty()) {
            this.openEndsDisplay.innerHTML = '';
            return;
        }

        this.openEndsDisplay.innerHTML = `
            ${t('table.openEnds')} <span>${t('table.left')}: ${chain.leftEnd}</span> <span>${t('table.right')}: ${chain.rightEnd}</span>
        `;
    }

    renderHand(state) {
        this.handContainer.innerHTML = '';

        const hand = state.hands[0];
        const validMoves = state.currentPlayer === 0 ? this.game.getValidMoves() : [];
        const playableTiles = new Set(validMoves.map(m => m.tile.toKey()));
        const isYourTurn = state.currentPlayer === 0 && state.gamePhase === 'playing';

        // Sort hand for easier viewing
        const tiles = hand.getTiles().sort((a, b) => {
            if (a.high !== b.high) return b.high - a.high;
            return b.low - a.low;
        });

        tiles.forEach(tile => {
            const domino = createDominoFromTile(tile, 'vertical');

            const isPlayable = playableTiles.has(tile.toKey());

            if (isPlayable && isYourTurn) {
                domino.classList.add('playable');
                domino.addEventListener('click', () => this.handleTileClick(tile));
            } else {
                domino.classList.add('disabled');
            }

            this.handContainer.appendChild(domino);
        });
    }

    handleTileClick(tile) {
        const validMoves = this.game.getValidMoves();
        const movesForTile = validMoves.filter(m => m.tile.equals(tile));

        if (movesForTile.length === 0) return;

        if (movesForTile.length === 1) {
            const end = movesForTile[0].end;
            // Analyze the turn for mano-level feedback (AI recommendation, the
            // played move's score, and the cerrar decision) BEFORE the play
            // mutates state. Deferred to play time for multi-end tiles below.
            const analysis = this._analyzeHumanTurn(tile, end);
            this._checkSlamCondition(tile);
            this.game.playTurn(tile, end, { aiRecommendation: analysis?.recommendation ?? null, turnAnalysis: analysis });
            this.afterHumanPlay();
        } else {
            this.selectedTile = tile;
            this.showEndSelection(tile);
        }
    }

    showEndSelection(tile) {
        const state = this.game.getState();
        this.leftEndBtn.textContent = `${t('table.left')} [${state.chain.leftEnd}]`;
        this.rightEndBtn.textContent = `${t('table.right')} [${state.chain.rightEnd}]`;
        this.endSelection.classList.add('visible');
        this.modalOverlay.classList.add('visible');
    }

    playSelectedTile(end) {
        if (!this.selectedTile) return;

        const tile = this.selectedTile;
        // State is unchanged since the tile was selected (still the human's turn,
        // awaiting the end choice), so we analyze now with the full move known.
        const analysis = this._analyzeHumanTurn(tile, end);
        this._checkSlamCondition(tile);
        this.game.playTurn(tile, end, { aiRecommendation: analysis?.recommendation ?? null, turnAnalysis: analysis });
        this.hideEndSelection();
        this.afterHumanPlay();
    }

    /**
     * Genín's analysis of your move, made before the play changes the state:
     * his pick, the grade inputs and the cerrar decision. Notes whether he had
     * shown you advice this turn (the game log keeps it). @private
     */
    _analyzeHumanTurn(tile, end) {
        const state = this.game.getState();
        const advice = this._shownAdviceMove(state);
        const analysis = this.ai.analyzeHumanTurn(state, 0, { tile, end }, advice);
        if (analysis) analysis.adviceShown = !!advice;
        return analysis;
    }

    cancelSelection() {
        this.selectedTile = null;
        this.hideEndSelection();
    }

    hideEndSelection() {
        this.selectedTile = null;
        this.endSelection.classList.remove('visible');
        this.modalOverlay.classList.remove('visible');
    }

    handlePass() {
        if (this.game.mustPass()) {
            this.game.pass();
            this.afterHumanPlay();
        }
    }

    afterHumanPlay() {
        const state = this.game.getState();
        if (state.gamePhase === 'playing' && !this.game.isHumanTurn()) {
            this.scheduleAITurn();
        }
    }

    scheduleAITurn() {
        if (this.multiplayer) return; // the room plays the AI seats
        const state = this.game.getState();
        const oneTileLeft = state.hands[state.currentPlayer].getTiles().length === 1;
        if (state.chain.isEmpty() || this.game.mustPass() || oneTileLeft) {
            // First move, forced pass, or last tile — play quickly, no indicator
            setTimeout(() => this.playAITurn(), 800);
        } else {
            this.showThinkingIndicator(state.currentPlayer);
            setTimeout(() => {
                this.hideThinkingIndicator();
                setTimeout(() => this.playAITurn(), 500);
            }, 5500);
        }
    }

    showThinkingIndicator(player) {
        this.hideThinkingIndicator();
        const nameEl = this.playerNames[player];
        if (!nameEl) return;
        const indicator = document.createElement('span');
        indicator.className = 'thinking-indicator';
        indicator.textContent = t('thinking');
        nameEl.parentElement.appendChild(indicator);
    }

    hideThinkingIndicator() {
        document.querySelectorAll('.thinking-indicator').forEach(el => el.remove());
    }

    playAITurn() {
        const state = this.game.getState();

        if (state.gamePhase !== 'playing' || state.currentPlayer === 0) {
            return;
        }

        // Use SmartAI to choose the best move
        const move = this.ai.chooseMove(state, state.currentPlayer);

        if (move) {
            this._checkSlamCondition(move.tile);
            this.game.playTurn(move.tile, move.end, { reasoning: move.reasoning, reasoningI18n: move.reasoningI18n });
        } else {
            this.game.pass();
        }

        const newState = this.game.getState();
        if (newState.gamePhase === 'playing' && !this.game.isHumanTurn()) {
            this.scheduleAITurn();
        }
    }

    showHandEndMessage(data) {
        const winnerName = GameState.getTeamName(data.winningTeam);
        const isYourTeam = data.winningTeam === 0;
        const state = this.game.getState();

        let title, text;
        if (data.reason === 'domino') {
            title = isYourTeam ? t('result.handWon') : t('result.handLost');
            text = `${aboutPlayer('result.domino', data.dominoPlayer)}\n${t('result.dominoScore', winnerName, data.points)}`;
        } else if (data.reason === 'closed') {
            const closer = aboutPlayer('result.closed', data.closingPlayer);
            title = isYourTeam ? t('result.handWon') : t('result.handLost');
            if (data.winningTeam === -1) {
                text = `${closer}\n${t('result.closedTie')}`;
            } else {
                text = `${closer}\n${t('result.closedWin', winnerName)}\n${t('result.points', data.points)}`;
            }
        } else {
            title = isYourTeam ? t('result.handWon') : t('result.handLost');
            if (data.winningTeam === -1) {
                text = `${t('result.blocked')}\n${t('result.blockedTie')}`;
            } else {
                text = `${t('result.blocked')}\n${t('result.blockedWin', winnerName)}\n${t('result.points', data.points)}`;
            }
        }

        text += `\n\n${t('result.matchScore', data.matchScores[0], data.matchScores[1])}`;

        // Show remaining tiles for all players
        text += `\n\n${t('result.remaining')}`;
        for (let i = 0; i < 4; i++) {
            const hand = state.hands[i];
            const playerName = GameState.getPlayerName(i);
            const pips = hand.pipCount();
            if (hand.isEmpty()) {
                text += `\n${playerName}: ${t('result.empty')}`;
            } else {
                const tiles = hand.getTiles().map(tile => tile.toString()).join(' ');
                text += `\n${playerName} (${t('result.pips', pips)}): ${tiles}`;
            }
        }

        // Show quiz results if any were taken this hand
        const quizResultsText = this.getHandQuizResultsText();
        if (quizResultsText) {
            text += quizResultsText;
        }

        this.messageTitle.textContent = title;
        this.messageText.textContent = text;
        this.messageBox.classList.toggle('opponent-win', !isYourTeam);
        this.messageBox.classList.add('visible');
        this.modalOverlay.classList.add('visible');

        // Always reset to hand-end button state (may be stale from a prior match-end)
        if (this.matchHighlight) this.matchHighlight.style.display = 'none';
        this.continueBtn.textContent = t('btn.continue');
        this.reviewBtn.style.display = 'none';
        if (this.messageGenin) this.messageGenin.style.display = 'none';

        // Mano-level coaching feedback for the hand just finished.
        this._renderHandFeedback(data);

        const reasonText = data.reason === 'domino' ? t('log.domino') :
                           data.reason === 'closed' ? t('log.cerrado') : t('log.tranque');
        this.log(reasonText, 'system');
        if (data.winningTeam >= 0) {
            this.log(t('log.teamPoints', winnerName, data.points), 'system');
        } else {
            this.log(t('log.tie'), 'system');
        }

        // Finalize any pending cerrar decision outcome (dev diagnostic, debug mode only)
        if (data.reason === 'closed') {
            this.ai.finalizeCerrarOutcome(data, this.game.getState().hands);
        }
    }

    /**
     * Record lifetime stats for a finished hand (with your suit signals from it,
     * for Stats → Your signals) and award any hand badges.
     * Called for every hand, including the match-ending one.
     * @private
     */
    _recordHandStats(data, styleSignals = []) {
        this.playerStats.recordHandResult(data, this.game.getMatchHistory());
        if (styleSignals.length) this.playerStats.recordStyleHand(styleSignals);
        const hBadges = this.badgeSystem.checkHandBadges(this.playerStats.get());
        if (hBadges.length) this.badgeToast.showBadges(hBadges);
        this.playerStats.save(this.playerStats.get());
    }

    getHandQuizResultsText() {
        const matchHistory = this.game.getMatchHistory();
        if (!matchHistory || !matchHistory.currentHand) return '';

        const quizResults = matchHistory.currentHand.quizResults || [];
        if (quizResults.length === 0) return '';

        let text = `\n\n--- ${t('quiz.resultsTitle')} ---`;

        for (const quiz of quizResults) {
            const playerName = GameState.getPlayerName(quiz.targetPlayer);

            // Calculate which tiles were correct, wrong, missed
            const predicted = new Set(quiz.userPrediction);
            const actual = new Set(quiz.actualHand);
            const correct = quiz.userPrediction.filter(t => actual.has(t));
            const wrong = quiz.userPrediction.filter(t => !actual.has(t));
            const missed = quiz.actualHand.filter(t => !predicted.has(t));

            text += `\n\n${t('quiz.predictionFor', playerName)}`;
            text += `\n${t('quiz.score')}: ${quiz.score} ${t('debrief.predictions.points')}`;

            if (correct.length > 0) {
                text += `\n✓ ${t('quiz.correct')}: ${correct.join(' ')}`;
            }
            if (wrong.length > 0) {
                text += `\n✗ ${t('quiz.wrong')}: ${wrong.join(' ')}`;
            }
            if (missed.length > 0) {
                text += `\n? ${t('quiz.missed')}: ${missed.join(' ')}`;
            }
        }

        return text;
    }

    /**
     * Render the mano-level coaching feedback for the hand that just finished:
     * a compact "outcome · verdict" line plus an expandable key-moment detail.
     * Local and rule-based (no API) — built from MatchHistory play records and
     * the per-turn instrumentation captured in SmartAI.analyzeHumanTurn.
     * @private
     */
    _renderHandFeedback(data) {
        if (!this.messageFeedback) return;
        if (this.feedbackDetail) this.feedbackDetail.style.display = 'none'; // collapse

        const hand = this.game.getMatchHistory()?.currentHand;
        let fb = null;
        try {
            fb = hand ? buildHandFeedback(hand, data, 0) : null;
        } catch (e) {
            console.warn('Hand feedback generation failed:', e);
        }
        if (!fb) {
            this.messageFeedback.style.display = 'none';
            return;
        }

        const text = feedbackTexts(fb);
        this.feedbackVerdict.textContent = `${text.outcome} · ${text.verdict}`;

        if (fb.moment) {
            this.feedbackDetail.textContent = text.detail;
            this.feedbackWhy.style.display = '';
            this.feedbackWhy.textContent = t('coach.why');
        } else {
            this.feedbackDetail.textContent = '';
            this.feedbackWhy.style.display = 'none';
        }
        this.messageFeedback.style.display = 'block';
    }

    /** @private Toggle the expandable "Why?" detail on the feedback card. */
    _toggleFeedbackDetail() {
        if (!this.feedbackDetail) return;
        const showing = this.feedbackDetail.style.display !== 'none';
        this.feedbackDetail.style.display = showing ? 'none' : 'block';
    }

    /**
     * Match-end highlight for your team's win: a zapato (opponents at 0) or a
     * comeback (won after trailing by 50+). Hidden otherwise.
     * @private
     */
    _renderMatchHighlight(data) {
        if (!this.matchHighlight) return;
        const hands = this.game.getMatchHistory()?.hands || [];
        const [hl] = matchHighlights(hands, data.winner, data.finalScores);
        if (!hl) {
            this.matchHighlight.style.display = 'none';
            return;
        }
        this.matchHighlight.textContent = hl.type === 'zapato'
            ? t('moment.zapato', hl.us)
            : t('moment.comeback', hl.deficit);
        this.matchHighlight.className = `match-highlight ${hl.type}`;
        this.matchHighlight.style.display = 'inline-block';
    }

    showMatchEndMessage(data) {
        const winnerName = GameState.getTeamName(data.winner);
        const isYourTeam = data.winner === 0;

        this.messageTitle.textContent = isYourTeam ? t('result.matchWon') : t('result.matchLost');
        this.messageText.textContent = `${t('log.teamWins', winnerName)}\n\n${t('result.finalScore', data.finalScores[0], data.finalScores[1])}`;
        this.messageBox.classList.toggle('opponent-win', !isYourTeam);
        this.messageBox.classList.add('visible');
        this.modalOverlay.classList.add('visible');

        // Show celebrating Genín on match win
        if (this.messageGenin) {
            this.messageGenin.style.display = isYourTeam ? 'block' : 'none';
        }

        // Zapato / comeback highlight on your team's win (UX-A)
        this._renderMatchHighlight(data);

        // Per-hand feedback card is a hand-end concept — never show it at match-end.
        if (this.messageFeedback) this.messageFeedback.style.display = 'none';

        // Hide the "New Match" button entirely — Play Analysis is the only action
        // on this modal. New Match is available inside the debrief, or via the
        // header "New Game" button once the debrief is opened/closed.
        this.continueBtn.style.display = 'none';
        this.reviewBtn.style.display = 'inline-block';

        // Block the header "New Game" button while the match-end modal is showing
        // so an accidental tap on it can't skip the analysis screen
        this.newGameBtn.disabled = true;

        // Multiplayer: Review Game as in single player, plus Rematch (everyone taps it).
        // Room (header) is still there to change seats first.
        if (this.multiplayer) {
            this.continueBtn.style.display = '';
            this.newGameBtn.disabled = false;
            this._renderRematchState();
        }

        this.log(t('log.matchOver'), 'system');
        this.log(t('log.teamWins', winnerName), 'system');

        // Record coaching data, match result, and check for match badges
        const mh = this.game.getMatchHistory();
        this.playerStats.recordCoachingData(mh.getHumanStats(), mh.getQuizStats());
        this.playerStats.recordMatchResult(data);
        const mBadges = this.badgeSystem.checkMatchBadges(this.playerStats.get());
        if (mBadges.length) this.badgeToast.showBadges(mBadges);
        this.playerStats.save(this.playerStats.get());
        this.statsSync.sync();

        if (!this.multiplayer) this._saveGameLog(data);
    }

    /**
     * Keep the stats in step with this person's other devices, when linked
     * (docs/CROSS_DEVICE_STATS.md): at start, after each match, back online,
     * back in view, and when Stats opens. A shared link (…/#sync=CODE) opens
     * Stats and asks before linking.
     */
    _initStatsSync() {
        const sync = this.statsSync;
        sync.onChange = () => {
            // Badges the combined record has earned go in the list, without a
            // toast: another device may already have celebrated them.
            const s = this.playerStats.get();
            this.badgeSystem.checkHandBadges(s);
            this.badgeSystem.checkMatchBadges(s);
            this.playerStats.save(s);
            this.statsUI.refresh?.();
        };
        const code = StatsSync.codeFromHash();
        if (code) {
            history.replaceState(null, '', location.pathname + location.search);
            this.statsUI.askJoin?.(code);
        }
        sync.sync();
        window.addEventListener('online', () => sync.sync());
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') sync.syncIfStale(60_000);
        });
    }

    /**
     * Keep this match's moves on the device for Stats → Export my games.
     * Single player only (a room's other hands aren't known here). Never
     * gets in the way of the match end. @private
     */
    _saveGameLog(data) {
        try {
            const levels = [0, 1, 2, 3].map(seat => (seat === 0 ? 'human' : this.ai.difficulties?.[seat] || null));
            GameLogStore.add(serializeMatch(this.game.getMatchHistory(), {
                levels,
                finalScore: data.finalScores,
                winner: data.winner,
                target: Rules.MATCH_TARGET,
                version: t('app.version').replace(/^v/, ''),
            }));
        } catch (e) {
            console.warn('Could not save the game log', e);
        }
    }

    showDebrief() {
        // Hide message box first
        this.messageBox.classList.remove('visible');
        this.modalOverlay.classList.remove('visible');

        // Re-enable the header "New Game" button now that the debrief is open
        // (the debrief has its own "New Match" button; the header button is a fallback
        // in case the user closes the debrief without starting a new game)
        this.newGameBtn.disabled = false;

        // Show debrief UI
        const matchHistory = this.game.getMatchHistory();
        this.debriefUI.show(matchHistory);
    }

    handleContinue() {
        this.messageBox.classList.remove('visible');
        this.modalOverlay.classList.remove('visible');

        if (this.multiplayer) {
            const phase = this.game.getState().gamePhase;
            if (phase === 'handOver') {
                this.game.newHand(); // ready — the room deals when everyone is
                this.log(t('mp.log.waiting'), 'system');
            } else if (phase === 'matchOver') {
                this.multiplayer.rematch(); // the room deals when everyone has tapped it
                this.messageBox.classList.add('visible');
                this.modalOverlay.classList.add('visible');
                this._renderRematchState();
            } else {
                this.lobbyUI.openRoom();
            }
            return;
        }

        const state = this.game.getState();
        if (state.gamePhase === 'matchOver') {
            this.continueBtn.textContent = t('btn.continue');
            this.reviewBtn.style.display = 'none';
            this.startNewGame();
        } else if (state.gamePhase === 'handOver') {
            this._turnAdvice = null;
            this.logHandSeparator();
            this.ai.resetForNewHand();
            if (this.probAnalyzer) this.probAnalyzer.reset();
            this.game.newHand();

            // Initialize hand tracker with new human hand
            const newState = this.game.getState();
            this.handTracker.initHand(newState.hands[0]);

            // Initialize per-player views with each player's hand
            for (let i = 0; i < 4; i++) {
                this.playerViews[i].resetAffinities();
                this.playerViews[i].initOwnHand(newState.hands[i]);
            }
            this._startStyleHand();

            this.updateQuizButton();

            if (!this.game.isHumanTurn()) {
                this.scheduleAITurn();
            }
        }
    }

    log(message, className = '') {
        const entry = document.createElement('div');
        entry.className = `log-entry ${className}`;
        entry.textContent = message;
        this.logContainer.appendChild(entry);
        this.scrollLogToBottom();
    }

    showPassBadge(playerIndex) {
        const playerInfo = document.getElementById(`player-${playerIndex}-name`);
        if (!playerInfo) return;
        const container = playerInfo.parentElement;

        // Remove any existing badge
        const existing = container.querySelector('.pass-badge');
        if (existing) existing.remove();

        const badge = document.createElement('div');
        badge.className = 'pass-badge';
        badge.textContent = t('pass');
        container.appendChild(badge);

        // Remove after animation completes
        setTimeout(() => badge.remove(), 4000);
    }

    /**
     * Keep, by each seat, the numbers that player has passed on this hand (a pass
     * is public: they hold neither end). Read from the hand's history, so a reload
     * or a reconnect shows them too; a new hand starts with none.
     */
    updatePassMarks() {
        if (!this.passMarks) return;
        const plays = this.game.getMatchHistory()?.currentHand?.plays || [];
        // Memory aids off: no marks (playing from memory)
        const passed = this.memoryAids ? passedNumbers(plays) : [[], [], [], []];
        for (let i = 0; i < 4; i++) {
            const el = this.passMarks[i];
            if (!el) continue;
            const nums = passed[i];
            const list = nums.join(', ');
            const label = !nums.length ? ''
                : i === 0 ? t('table.youPassedOn', list) : t('table.passedOn', GameState.getPlayerName(i), list);
            const key = `${nums.join(',')}|${label}`;
            if (el.dataset.key === key) continue;
            const before = new Set((el.dataset.nums || '').split(',').filter(Boolean).map(Number));
            el.dataset.key = key;
            el.dataset.nums = nums.join(',');
            el.hidden = nums.length === 0;
            if (!nums.length) {
                el.innerHTML = '';
                el.removeAttribute('aria-label');
                el.removeAttribute('title');
                continue;
            }
            el.innerHTML = nums.map(n =>
                `<span class="pass-mark${before.has(n) ? '' : ' new'}">${n}</span>`
            ).join('');
            el.setAttribute('aria-label', label);
            el.title = label;
        }
    }

    logHandSeparator() {
        const separator = document.createElement('div');
        separator.className = 'log-separator';
        separator.innerHTML = `<span>${t('log.newHand')}</span>`;
        this.logContainer.appendChild(separator);
        this.scrollLogToBottom();
    }

    scrollLogToBottom() {
        // Use setTimeout to ensure DOM has fully updated
        setTimeout(() => {
            this.logContainer.scrollTop = this.logContainer.scrollHeight;
        }, 0);
    }

    clearLog() {
        this.logContainer.innerHTML = '';
    }

    // ==================== Genín Advice Methods ====================

    updateGeninAdviceVisibility(state) {
        if (!this.geninAdviceContainer) return;

        // Multiplayer: ask for a playable tile instead of !mustPass (getValidMoves
        // is also empty while your move is in flight).
        const canPlay = this.multiplayer ? this.game.getValidMoves().length > 0 : !this.game.mustPass();
        const shouldShow = state.currentPlayer === 0 &&
                           state.gamePhase === 'playing' &&
                           canPlay;

        this.geninAdviceContainer.style.display = shouldShow ? 'flex' : 'none';

        if (!shouldShow) {
            this.hideAdviceBubble();
        }
    }

    toggleAdviceBubble() {
        if (this.adviceBubbleVisible) {
            this.hideAdviceBubble();
            return;
        }

        const state = this.game.getState();
        const rec = this._adviceForTurn(state);

        // Clear previous content
        this.speechDomino.innerHTML = '';
        this.speechEnd.textContent = '';
        this.speechReason.classList.remove('sassy');
        this.speechDetail.textContent = '';
        this.speechAvatar.src = 'img/genin-advising.png';

        if (!rec) {
            // Must pass (shouldn't happen since we hide the button, but safety)
            this.speechReason.textContent = t('advice.mustPass');
            this.showAdviceBubble();
            return;
        }

        // Render the recommended domino
        const domino = createDominoFromTile(rec.tile, 'vertical');
        this.speechDomino.appendChild(domino);

        // Set end indicator
        const endText = rec.end === 'left' ? t('advice.playLeft') : t('advice.playRight');
        this.speechEnd.textContent = '\u2192 ' + endText;

        // Determine mode: first tile, sassy, or normal
        const isFirstTile = state.chain.isEmpty();
        const validMoves = this.game.getValidMoves();
        const isOnlyMove = validMoves.length === 1 && !isFirstTile;
        // The first hand must open with the [6|6]: no choice to advise on.
        const isForcedOpening = validMoves.length === 1 && isFirstTile;

        if (isForcedOpening) {
            this.speechReason.textContent = t('advice.forcedOpening');
        } else if (isOnlyMove) {
            // Sassy mode
            this.speechReason.textContent = t('advice.onlyMove');
            this.speechReason.classList.add('sassy');
            this.speechAvatar.src = 'img/genin-thinking.png';
        } else if (isFirstTile) {
            // First tile mode
            this.speechReason.textContent = t('advice.firstTile');
        } else {
            // Normal mode — get brief strategic explanation
            const score = this.ai.scoreMove(rec, state, 0);
            const briefReason = this.ai.explainer.explainBrief(rec, score, state, 0, this.ai);
            this.speechReason.textContent = briefReason;
            this.speechDetail.textContent = this.buildAdviceDetail(rec, state);
        }

        this.showAdviceBubble();
    }

    /**
     * Genín's advice for the current turn, computed once and reused: reopening the
     * bubble shows the same tile, and the play is graded against what was shown
     * (a fresh Master search can prefer a near-tied different tile).
     * @private
     */
    _adviceForTurn(state) {
        const key = this._turnKey(state);
        if (this._turnAdvice?.key !== key) {
            this._turnAdvice = { key, rec: this.ai.getRecommendation(state, 0) };
        }
        return this._turnAdvice.rec;
    }

    /** The move Genín showed the player this turn, or null if they didn't ask. @private */
    _shownAdviceMove(state) {
        return this._turnAdvice?.key === this._turnKey(state) ? (this._turnAdvice.rec?.move || null) : null;
    }

    /** Identifies the human's current decision point within the hand. @private */
    _turnKey(state) {
        return `${state.chain.size()}:${state.currentPlayer}:${state.hands[0].size()}`;
    }

    showAdviceBubble() {
        if (this.geninSpeechBubble) {
            this.geninSpeechBubble.style.display = 'block';
        }
        this.adviceBubbleVisible = true;
    }

    hideAdviceBubble() {
        if (this.geninSpeechBubble) {
            this.geninSpeechBubble.style.display = 'none';
        }
        this.adviceBubbleVisible = false;
        if (this.speechReason) {
            this.speechReason.classList.remove('sassy');
        }
        if (this.speechDetail) {
            this.speechDetail.textContent = '';
        }
    }

    buildAdviceDetail(rec, state) {
        const chain = state.chain;
        if (chain.isEmpty()) return '';

        const lines = [];
        const opponents = this.ai.getOpponents(0);
        const partnerIndex = 2;
        const hand = state.hands[0];

        // 0. Firme detection — you hold ALL remaining tiles of a suit on an open end
        const { newLeftEnd, newRightEnd } = this.ai._getEndsAfterPlay(rec, chain);
        const checkFirme = (endValue) => {
            const myCount = this.ai.countSuitInHand(hand, endValue);
            const remaining = this.ai.getRemainingInSuit(endValue);
            return myCount > 0 && myCount === remaining ? myCount : 0;
        };

        const leftFirme = checkFirme(chain.leftEnd);
        const rightFirme = checkFirme(chain.rightEnd);

        if (leftFirme > 0 || rightFirme > 0) {
            // Report each firme (could be both ends)
            if (leftFirme > 0) {
                lines.push(t('advice.detail.firme', chain.leftEnd, leftFirme));
            }
            if (rightFirme > 0 && chain.leftEnd !== chain.rightEnd) {
                lines.push(t('advice.detail.firme', chain.rightEnd, rightFirme));
            }

            // Is this move spending or preserving a firme?
            const playingOnFirmeEnd =
                (rec.end === 'left' && leftFirme > 0) || (rec.end === 'right' && rightFirme > 0);
            const firmeEnd = rec.end === 'left' ? chain.leftEnd : chain.rightEnd;

            if (playingOnFirmeEnd) {
                lines.push(t('advice.detail.firmeSpend', firmeEnd));
            } else {
                lines.push(t('advice.detail.firmePreserve', leftFirme > 0 ? chain.leftEnd : chain.rightEnd));
            }
        }

        // 1. Check for cuadrar/cerrar
        if (newLeftEnd === newRightEnd) {
            const squaredVal = newLeftEnd;
            const currentCount = chain.countValue(squaredVal);
            const tileAdds = rec.tile.isDouble() ? 2 : ((rec.tile.high === squaredVal ? 1 : 0) + (rec.tile.low === squaredVal ? 1 : 0));
            const afterCount = currentCount + tileAdds;

            // Cerrar: placing the 7th tile of the suit, or the 6th if the double is still outstanding
            const doubleOnChain = chain.getTiles().some(t => t.isDouble() && t.high === squaredVal);
            const isCerrar = afterCount >= 7 || (afterCount >= 6 && !doubleOnChain);

            if (isCerrar) {
                lines.push(t('advice.detail.cerrar', squaredVal));
            } else {
                lines.push(t('advice.detail.cuadrar', squaredVal));
            }

            for (const opp of opponents) {
                const facts = this.handTracker.getKnownFacts(opp);
                if (facts.deadSuits.includes(squaredVal)) {
                    lines.push(t('advice.detail.oppsLack', GameState.getPlayerName(opp), squaredVal));
                } else {
                    const blockProb = Math.round(this.handTracker.getBlockingProbability(opp, squaredVal, squaredVal) * 100);
                    if (blockProb >= 40) {
                        lines.push(t('advice.detail.oppBlocked', GameState.getPlayerName(opp), blockProb));
                    }
                }
            }
            return lines.join('\n');
        }

        // 2. Check for blocking (opponent lacks a new end value)
        for (const opp of opponents) {
            const deadSuits = this.ai.inferredDeadSuits[opp];
            if (deadSuits.has(newLeftEnd) || deadSuits.has(newRightEnd)) {
                const lackVal = deadSuits.has(newLeftEnd) ? newLeftEnd : newRightEnd;
                lines.push(t('advice.detail.oppsLack', GameState.getPlayerName(opp), lackVal));
            }
        }
        if (lines.length > 0) return lines.join('\n');

        // 3. Partner support — show partner's likely tiles if their suit is relevant
        const partnerSuit = this.ai.signaledSuits[partnerIndex];
        if (partnerSuit !== null) {
            const partnerFacts = this.handTracker.getKnownFacts(partnerIndex);
            if (partnerFacts.tileCount > 0) {
                const likely = this.handTracker.getMostLikely(partnerIndex, partnerFacts.tileCount);
                const inSuit = likely.filter(entry => entry.tile.hasValue(partnerSuit) && entry.probability >= 0.3);
                if (inSuit.length > 0) {
                    const tileStr = inSuit.slice(0, 3).map(entry => entry.tile.toString()).join(' ');
                    lines.push(t('advice.detail.partnerSuit', partnerSuit));
                    lines.push(t('advice.detail.partnerLikely', tileStr));
                }
            }
        }
        if (lines.length > 0) return lines.join('\n');

        // 4. Late game — show estimated opponent likely tiles
        if (chain.size() >= 16) {
            for (const opp of opponents) {
                const facts = this.handTracker.getKnownFacts(opp);
                if (facts.tileCount > 0 && facts.tileCount <= 3) {
                    const likely = this.handTracker.getMostLikely(opp, facts.tileCount);
                    const topTiles = likely.filter(entry => entry.probability >= 0.3);
                    if (topTiles.length > 0) {
                        const tileStr = topTiles.map(entry => entry.tile.toString()).join(' ');
                        lines.push(t('advice.detail.oppLikely', GameState.getPlayerName(opp), tileStr));
                    }
                }
            }
        }

        return lines.join('\n');
    }

    // ==================== Quiz Modal Methods ====================

    showQuizModal() {
        // Reset quiz state
        this.quizTargetPlayer = null;
        this.quizSelectedTiles = new Set();

        // Reset UI
        this.targetBtns.forEach(btn => btn.classList.remove('active'));
        if (this.quizContext) {
            this.quizContext.innerHTML = `<p>${t('quiz.selectPrompt')}</p>`;
        }
        if (this.quizTileGrid) {
            this.quizTileGrid.innerHTML = '';
        }
        this.updateQuizSelectionCount();
        if (this.quizResult) {
            this.quizResult.style.display = 'none';
        }
        if (document.querySelector('.quiz-content')) {
            document.querySelector('.quiz-content').style.display = 'block';
        }

        // Show modal
        if (this.quizModal) {
            this.quizModal.classList.add('visible');
        }
        if (this.quizOverlay) {
            this.quizOverlay.classList.add('visible');
        }
    }

    hideQuizModal() {
        if (this.quizModal) {
            this.quizModal.classList.remove('visible');
        }
        if (this.quizOverlay) {
            this.quizOverlay.classList.remove('visible');
        }
    }

    selectQuizTarget(player) {
        this.quizTargetPlayer = player;
        this.quizSelectedTiles = new Set();

        // Update target buttons
        this.targetBtns.forEach(btn => {
            btn.classList.toggle('active', parseInt(btn.dataset.player, 10) === player);
        });

        // Update context with known facts
        this.updateQuizContext(player);

        // Render tile picker
        this.renderQuizTilePicker(player);

        // Update selection count
        this.updateQuizSelectionCount();
    }

    updateQuizContext(player) {
        if (!this.quizContext) return;

        const facts = this.handTracker.getKnownFacts(player);
        const playerName = this.handTracker.getPlayerName(player);

        let html = `<p>${t('quiz.hasTiles', `<strong>${playerName}</strong>`, `<strong>${facts.tileCount}</strong>`)}</p>`;

        if (facts.deadSuits.length > 0) {
            html += '<div class="known-facts">';
            html += `<div class="fact">${t('quiz.lacksTiles', facts.deadSuits.join(', '))}</div>`;
            html += '</div>';
        }

        this.quizContext.innerHTML = html;
    }

    renderQuizTilePicker(player) {
        if (!this.quizTileGrid) return;

        const unplayedTiles = this.handTracker.getUnplayedTiles();
        const facts = this.handTracker.getKnownFacts(player);

        // Sort tiles for display (by high value, then low value)
        unplayedTiles.sort((a, b) => {
            if (a.high !== b.high) return b.high - a.high;
            return b.low - a.low;
        });

        this.quizTileGrid.innerHTML = '';

        for (const tile of unplayedTiles) {
            const key = tile.toKey();
            const isImpossible = facts.deadSuits.some(suit => tile.hasValue(suit));

            const domino = this.createQuizTileElement(tile);
            domino.dataset.tileKey = key;

            if (isImpossible) {
                domino.classList.add('impossible');
                domino.title = 'Player cannot have this tile (passed on this suit)';
            }

            domino.addEventListener('click', () => this.toggleQuizTileSelection(key, domino, isImpossible));

            this.quizTileGrid.appendChild(domino);
        }

        // Update target count
        this.quizTargetTiles = facts.tileCount;
        this.updateQuizSelectionCount();
    }

    createQuizTileElement(tile) {
        const div = document.createElement('div');
        div.className = 'domino vertical';

        const createHalf = (value) => {
            const positions = PIP_POSITIONS[value] || [];
            const pips = positions.map(pos => `<div class="pip ${pos}"></div>`).join('');
            return `<div class="domino-half">${pips}</div>`;
        };

        div.innerHTML = createHalf(tile.high) + createHalf(tile.low);
        return div;
    }

    toggleQuizTileSelection(key, domino, isImpossible) {
        if (isImpossible) {
            // Still allow selection but show warning
        }

        if (this.quizSelectedTiles.has(key)) {
            this.quizSelectedTiles.delete(key);
            domino.classList.remove('selected');
        } else {
            this.quizSelectedTiles.add(key);
            domino.classList.add('selected');
        }

        this.updateQuizSelectionCount();
    }

    updateQuizSelectionCount() {
        if (this.quizSelection) {
            this.quizSelection.textContent = t('quiz.selected', this.quizSelectedTiles?.size ?? 0, this.quizTargetTiles);
        }

        // Enable submit if at least one tile is selected
        if (this.submitQuizBtn) {
            this.submitQuizBtn.disabled = this.quizSelectedTiles.size === 0;
        }
    }

    submitQuiz() {
        if (this.quizTargetPlayer === null) return;

        const state = this.game.getState();
        const actualHand = state.hands[this.quizTargetPlayer];
        const predictedKeys = Array.from(this.quizSelectedTiles);
        const playerName = this.handTracker.getPlayerName(this.quizTargetPlayer);

        // Score the prediction
        const result = this.handTracker.scoreQuizPrediction(
            this.quizTargetPlayer,
            predictedKeys,
            actualHand
        );

        // Record in match history
        const matchHistory = this.game.getMatchHistory();
        matchHistory.recordQuizResult({
            targetPlayer: this.quizTargetPlayer,
            userPrediction: predictedKeys,
            actualHand: actualHand.getTiles().map(t => t.toKey()),
            score: result.score,
            correct: result.correct,
            wrong: result.wrong,
            missed: result.missed
        });

        // Save to persistent storage
        this.quizStorage.saveQuizResult({
            targetPlayer: this.quizTargetPlayer,
            score: result.score,
            correct: result.correct,
            wrong: result.wrong,
            missed: result.missed
        });

        // Show confirmation instead of results (results shown at end of hand)
        this.showQuizConfirmation(playerName, predictedKeys.length);
    }

    showQuizResult(result) {
        // Hide content, show result
        if (document.querySelector('.quiz-content')) {
            document.querySelector('.quiz-content').style.display = 'none';
        }
        if (this.quizResult) {
            this.quizResult.style.display = 'block';
        }

        // Update score
        if (this.quizScoreValue) {
            this.quizScoreValue.textContent = result.score;
        }

        // Build breakdown
        if (this.quizBreakdown) {
            let html = `
                <div class="breakdown-row correct">
                    <span class="label">${t('quiz.correct')}</span>
                    <span class="value">+${result.correct * 10} (${result.correct} ${t('hand.tiles')})</span>
                </div>
                <div class="breakdown-row wrong">
                    <span class="label">${t('quiz.wrong')}</span>
                    <span class="value">-${result.wrong * 5} (${result.wrong} ${t('hand.tiles')})</span>
                </div>
                <div class="breakdown-row missed">
                    <span class="label">${t('quiz.missed')}</span>
                    <span class="value">-${result.missed * 2} (${result.missed} ${t('hand.tiles')})</span>
                </div>
            `;

            // Show tile details
            const details = result.details;
            if (details.correct.length > 0 || details.wrong.length > 0 || details.missed.length > 0) {
                html += '<div class="quiz-tiles-display">';

                if (details.correct.length > 0) {
                    html += `<h4>${t('quiz.correctlyPredicted')}</h4>`;
                    html += '<div class="quiz-tiles-row">';
                    for (const key of details.correct) {
                        const tile = Tile.fromKey(key);
                        html += `<span class="tile-mini correct">${tile.toString()}</span>`;
                    }
                    html += '</div>';
                }

                if (details.wrong.length > 0) {
                    html += `<h4>${t('quiz.incorrectlyPredicted')}</h4>`;
                    html += '<div class="quiz-tiles-row">';
                    for (const key of details.wrong) {
                        const tile = Tile.fromKey(key);
                        html += `<span class="tile-mini wrong">${tile.toString()}</span>`;
                    }
                    html += '</div>';
                }

                if (details.missed.length > 0) {
                    html += `<h4>${t('quiz.missedTiles')}</h4>`;
                    html += '<div class="quiz-tiles-row">';
                    for (const key of details.missed) {
                        const tile = Tile.fromKey(key);
                        html += `<span class="tile-mini missed">${tile.toString()}</span>`;
                    }
                    html += '</div>';
                }

                html += '</div>';
            }

            this.quizBreakdown.innerHTML = html;
        }
    }

    showQuizConfirmation(playerName, tileCount) {
        // Hide content, show confirmation
        if (document.querySelector('.quiz-content')) {
            document.querySelector('.quiz-content').style.display = 'none';
        }
        if (this.quizResult) {
            this.quizResult.style.display = 'block';
        }

        // Update to show confirmation message
        if (this.quizScoreValue) {
            this.quizScoreValue.textContent = '?';
            this.quizScoreValue.style.color = '#8b5cf6';
        }

        // Show confirmation message instead of breakdown
        if (this.quizBreakdown) {
            this.quizBreakdown.innerHTML = `
                <div class="quiz-confirmation">
                    <p>${t('quiz.predictionRecorded', playerName, tileCount)}</p>
                    <p class="quiz-hint">${t('quiz.resultsAtEnd')}</p>
                </div>
            `;
        }

        // Update result title
        const resultTitle = document.getElementById('quiz-result-title');
        if (resultTitle) {
            resultTitle.textContent = t('quiz.recorded');
        }
    }
}

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    window.app = new DominoApp();
    console.log('7 Fichas initialized. Click "New Game" to start!');
});
