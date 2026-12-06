import { Rules } from '../engine/Rules.js';
import { GameState } from '../models/GameState.js';
import { StrategicExplainer } from './StrategicExplainer.js';
// Imported as `tr`: `t` is a common local tile variable in this file.
import { t as tr } from '../i18n/i18n.js';
import { phrase, say } from '../i18n/phrase.js';

/**
 * A move's note: its text now, and the same as a phrase ({ i18n, args }) that is
 * saved with the move, so the Debrief can show it in the language picked later.
 */
const because = (key, ...args) => ({ reasoning: tr(key, ...args), reasoningI18n: phrase(key, ...args) });

// ISMCTS budget for the search that GRADES a human's play at Master — larger than
// the AI's own (1000) so the win-rate grade is steadier (measured: fewer grade
// changes on re-analysis) at ~+15 ms typical per play. See CHANGELOG 1.9.0.
const GRADING_ITERATIONS = 2000;
// Floor for ismctsExploreAuto's scaling: at lopsided match scores a hand barely
// moves the match odds, and the search still has to tell the moves apart.
const MIN_REWARD_RANGE = 0.1;
// Genín (advice, the "Why?" win rates, play grades) keeps the hand-level
// 'margin' reward while Master plays 'match' (BACKLOG 0g.3b): his percentages
// read as "how often the hand was won", and the 5/15-point grade thresholds
// were calibrated on that scale.
const COACH_REWARD_SHAPING = 'margin';
// Matar la salida (docs/DESIGN.md 0l). Exception 1: the rule steps aside when
// the remaining tiles of the leader's number are, with at least this
// probability, all with my team.
const KILL_SALIDA_TEAM_OWNS_PROB = 0.85;
// Exception 4: a double counts as at risk of hanging when one or two other
// tiles of its number are still out — enough for someone to cover the end,
// too few to bring the number back. With none out, nobody else can cover it.
const KILL_SALIDA_DOUBLE_RISK_MAX = 2;
import { MonteCarloEvaluator } from './MonteCarloEvaluator.js';
import { Hand } from '../models/Hand.js';
import { ismcts } from './ISMCTSEvaluator.js';
import { ISMCTSGameState } from './ISMCTSGameState.js';

// Check for debug mode via URL parameter (?debug=ai)
const DEBUG_AI = typeof window !== 'undefined' && new URLSearchParams(window.location?.search || '').get('debug') === 'ai';

/**
 * SmartAI - An AI that follows strategic principles for partnership dominoes.
 *
 * Scoring factors (9):
 * 1. Suit Dominance - team control of the suit left open (-50 to +50)
 * 2. Double Management - unload doubles when you have cover
 * 3. Partner Support - support partner's lead (la salida)
 * 4. Own Suit Protection - don't kill your own signaled suit
 * 5. Firme Protection - preserve guaranteed plays on locked ends
 * 6. Blocking Potential - exploit opponent passes and inferred weaknesses
 * 7. Pip Management - prefer playing high-pip tiles early
 * 8. Hand Flexibility - maintain diverse playable values
 * 9. Pace Control - defensive/aggressive based on who's leading
 *
 * Priority Override System (v0.3):
 * Before weighted scoring, check priority conditions in order:
 * 1. Winning move (domino)
 * 2. High-confidence blocking (cuadrar with P > 0.7)
 * 3. Partner support (first 8 plays of hand)
 * Falls back to weighted scoring for all other decisions.
 *
 * Debug mode: Add ?debug=ai to URL to see AI decision logs in console.
 */
export class SmartAI {
    constructor() {
        this.explainer = new StrategicExplainer();
        this.handTracker = null; // Set by game controller
        this.playerViews = null; // Set by game controller (array of 4 PlayerViews)
        this.difficulties = ['master', 'master', 'master', 'master'];
        this.cerrarLog = []; // Session-wide cerrar decision outcomes (dev diagnostic)
        // Per-seat threshold for the "defensive close": take a P2 cuadrar block
        // at a pip disadvantage only when an opponent's tile count is at or below
        // this value. Default 2 = current behavior. 1 = only when an opponent has
        // a single tile left. 0 = never (disable defensive closing). Used by the
        // tournament harness to A/B the threshold.
        this.defensiveCloseThreshold = [2, 2, 2, 2];
        // Per-seat threshold for the "offensive close": take a P2 cuadrar block
        // for pip advantage only when the estimated pipAdvantage exceeds this
        // value. Default 5 (v1.1.2): the pip-advantage estimator has RMSE ~9
        // pips, so a threshold > 0 is needed to screen out noise-driven false
        // positives. Measured instrumentation: at threshold = 5, offensive
        // cuadrar volume drops ~15× and win rate among the remaining
        // offensive cerrados goes from 90% to 100%.
        this.cuadrarPipThreshold = [5, 5, 5, 5];
        // Per-seat experiment flag: when true, that seat boosts pip-dumping in
        // the late game so it steers incidental (non-block) closes toward a pip
        // advantage. A/B'd via the tournament harness. Default false.
        this.pipAwareClose = [false, false, false, false];
        // Per-seat experiment flag: when true, the fallback path re-scores moves
        // with a 2-ply lookahead (my move + next opponent's adversarial reply on
        // the most-likely deal) instead of the Monte Carlo blend. Default false.
        this.useLookahead2 = [false, false, false, false];
        // (v1.2.0) ISMCTS is now the master-level fallback unconditionally;
        // the previous useISMCTS[] per-seat flag was a transitional gate around
        // the BACKLOG 0f development and has been removed. The fallback now
        // dispatches on this.difficulties[playerIndex] in chooseMove().
        this.ismctsIterations = 1000;
        // Per-seat ISMCTS rollout policy (BACKLOG 0g.2): 'random' (canonical
        // uniform rollouts), 'decisive' (a rollout player one tile from domino
        // always plays it), or 'greedy' (decisive + ε-greedy highest-pip shed).
        // Harness variants rollout-decisive / rollout-greedy set these for A/Bs.
        this.ismctsRolloutPolicy = ['random', 'random', 'random', 'random'];
        // Per-seat ISMCTS terminal reward shaping (BACKLOG 0g.3): 'margin'
        // blends the winner's point haul (losing team's remaining pips) into
        // terminal values so the search distinguishes winning by 60 from
        // winning by 5; null is canonical binary win/loss. 'match' (BACKLOG
        // 0g.3b) scores each hand by the team's match-win probability after
        // it (MatchEquity.js), so the search reads the match score: safe at
        // match point, gambling for big hauls when far behind. Default 'match'
        // (56.0% CI 53.8-58.2 vs 'margin' in a 2,000-match A/B); 'margin' was
        // the v1.3.0 default (with pure mode below: 58.8% CI 54.5-63.1 vs the
        // v1.2.x hybrid). Harness variants reward-margin / reward-binary
        // revert for A/Bs.
        this.ismctsRewardShaping = ['match', 'match', 'match', 'match'];
        // Per-seat pure-ISMCTS mode (BACKLOG 0g.4): when true (and the seat is
        // master), the P2 cerrar / P3 block / P4 partner-support priorities are
        // skipped so the tree search evaluates those decisions itself — every
        // valid move (including closes) goes to the ISMCTS fallback. P1
        // (winning move) is kept as a trivial shortcut. Default true as of
        // v1.3.0: the priorities were designed to compensate for a weaker
        // fallback and measurably underperform the search (pure-ismcts 57.0%
        // CI 52.7-61.3 vs the hybrid). Harness variant legacy-hybrid restores
        // the v1.2.x configuration for A/Bs. Experienced/beginner seats are
        // unaffected (the gate requires difficulty === 'master').
        this.ismctsPure = [true, true, true, true];
        // Per-seat UCB exploration constant for the search (docs/DESIGN.md
        // 0j). 0.7071 suits results that span all of [0, 1]; the 'match'
        // reward spans far less at most match scores (0.23 at 0–0), so the
        // same constant explores more. With ismctsExploreAuto the constant is
        // multiplied by the reward's range at the current match score
        // (ISMCTSGameState.rewardRange), which keeps the exploration the same
        // relative to the reward at every score. On since v1.19.0: 52.2% ±
        // 1.1% of 8,000 matches against the fixed constant. Genín's searches
        // use the 'margin' reward, whose range is full, so they don't change.
        // Harness variants: explore-C fixes the constant (explore-0.7071 is
        // the behaviour before v1.19.0), explore-auto-C scales from base C.
        this.ismctsExploration = [0.7071, 0.7071, 0.7071, 0.7071];
        this.ismctsExploreAuto = [true, true, true, true];
        // Per-seat: the search scores a pip-tied cerrado for the closer's
        // team, as the rules do (experiment, docs/DESIGN.md 0k). Off: it
        // scores it as a hand nobody wins. Harness variant tie-close.
        this.ismctsTieToCloser = [false, false, false, false];
        // Per-seat tolerance for move randomization: in the fallback path, pick
        // uniformly among moves whose finalScore is within this many points of
        // the top. Default 0 = always pick the single best move (deterministic).
        // Used to measure the self-play cost of unpredictability.
        this.randomizeTolerance = [0, 0, 0, 0];
        // Read avoided ends as an affinity signal (INFERENCE 2b in
        // analyzePlayChoice)? Off. Before the 0h measurement it never fired
        // (it also required tile.hasValue(avoided), which only a cuadrar
        // tile satisfies). Once it fired, the ×0.85 / ×0.70 signal made
        // hand-reading slightly worse (Brier +0.0002, paired over 300
        // matches): players do hold fewer of the avoided suit (80% of
        // expected), but repeated avoidances of one suit multiply and
        // over-count it. At half strength it was worth only 0.0001.
        // The harness turns it on with --avoid-signal.
        this.avoidSignal = false;
        // Per-seat matar-la-salida rule (docs/DESIGN.md 0l, Mario's table
        // convention): the other team's leader still has the salida number
        // showing → this seat may only choose among the moves that cover it,
        // unless one of four exceptions applies (_killSalidaFilter). Master
        // restricts the search's first move; Experienced restricts its
        // candidates. Beginner is unaffected. Off until measured; harness
        // variant kill-salida turns it on.
        this.killSalida = [false, false, false, false];
        // How often the rule fired and which exception stepped in, per seat —
        // read by the harness (kill-salida A/Bs). Never reset by a new hand.
        this.killSalidaCounts = [0, 1, 2, 3].map(() => ({}));
        // (Firme detection now always uses getRemainingTilesInSuit; the
        // previous useAccurateFirmeCount flag was a transitional gate around
        // the off-by-one bug fix, confirmed non-regressive in a 500-match
        // A/B and locked in.)
        // (suitDominance now always uses getRemainingTilesInSuit; the
        // previous useAccurateSuitDominance flag was a transitional gate
        // around the off-by-one fix, confirmed non-regressive in a 500-match
        // A/B and locked in. analyzePlayChoice at the recordPlay path still
        // reads the legacy face-based helper — pending follow-up since per-seat
        // gating would contaminate shared inference state.)
        // (firmeProtection now always includes the A+B1+C move-effect signals:
        // bonus for exposing own latent firme, penalty for handing an opp
        // firme by playing your last V-tile, and a partner-leading damper
        // that softens preserve when partner is the overall leader and
        // blocked on the other end. The previous useFirmeStrategy gate was
        // confirmed non-regressive in a 500-match A/B and locked in.)
        // Optional instrumentation hook; called at the end of chooseMove with a
        // structured record describing which decision path fired. Left null in
        // production so there's no overhead when nothing is listening.
        this.onDecision = null;
        this.resetForNewHand();

        if (DEBUG_AI) {
            console.log('%c🎲 AI Debug Mode Enabled', 'color: #00d4ff; font-weight: bold; font-size: 14px');
            console.log('AI decisions will be logged to console.');
        }
    }

    /**
     * Set the HandTracker reference for probability-based decisions
     * @param {HandTracker} tracker
     */
    setHandTracker(tracker) {
        this.handTracker = tracker;
        this.monteCarloEvaluator = new MonteCarloEvaluator(tracker);
    }

    /**
     * Set the per-player PlayerView array for perspective-aware probability lookups
     * @param {PlayerView[]} views - Array of 4 PlayerViews (index = player)
     */
    setPlayerViews(views) {
        this.playerViews = views;
    }

    setDifficulty(playerIndex, level) {
        this.difficulties[playerIndex] = level;
    }

    /**
     * Reset state for a new hand
     */
    resetForNewHand() {
        // Track the opening play (la salida) for each player
        this.playerSalida = [null, null, null, null];

        // Track suit counts: how many of each number (0-6) have been played
        // Each number appears on exactly 7 tiles in a double-six set
        this.suitCounts = [0, 0, 0, 0, 0, 0, 0]; // Index = suit value (0-6)

        // Per-suit *tile* counter (vs. suitCounts which counts faces and
        // increments by 2 for a played double). Range 0..7. Used by the
        // accurate firme detector via getRemainingTilesInSuit().
        this.tileCountsBySuit = [0, 0, 0, 0, 0, 0, 0];

        // Track inferred "dead" suits for each player — PASSES ONLY (hard constraints)
        // Soft inferences from play choices are tracked separately in suitSkipCount
        this.inferredDeadSuits = [new Set(), new Set(), new Set(), new Set()];

        // Soft suit avoidance evidence: how many times each player bypassed playing
        // on a suit when they had the opportunity (and hadn't already passed on it).
        // suitSkipCount[player][value] — graduated, not binary.
        this.suitSkipCount = [
            new Array(7).fill(0),
            new Array(7).fill(0),
            new Array(7).fill(0),
            new Array(7).fill(0)
        ];

        // Track each player's "signaled" strong suit (from their plays)
        this.signaledSuits = [null, null, null, null];

        // Track if a player has "killed" their own signaled suit
        // Used for signal-reliability checks only — does NOT feed inferredDeadSuits
        this.killedOwnSuit = [false, false, false, false];

        // Track number of plays in this hand (for early-game priority rules)
        this.playCount = 0;

        // Pending cerrar decision for this hand (set when AI commits to cerrar, cleared at hand end)
        this._pendingCerrar = null;
    }

    /**
     * Update tracking when a tile is played.
     * Called by the game controller after each play.
     * @param {number} playerIndex - Who played
     * @param {Tile} tile - What they played
     * @param {string} end - Which end ('left' or 'right')
     * @param {number} leftEnd - Left end value before play (null if first play)
     * @param {number} rightEnd - Right end value before play (null if first play)
     */
    recordPlay(playerIndex, tile, end, leftEnd, rightEnd) {
        // Increment play count
        this.playCount++;

        // Update suit counts
        if (tile.isDouble()) {
            this.suitCounts[tile.high] += 2; // Double counts as 2 for that suit
        } else {
            this.suitCounts[tile.high]++;
            this.suitCounts[tile.low]++;
        }

        // Parallel per-tile count (each played tile contributes once per suit
        // it carries). A played V|V increments tileCountsBySuit[V] by 1, not 2.
        if (tile.isDouble()) {
            this.tileCountsBySuit[tile.high] += 1;
        } else {
            this.tileCountsBySuit[tile.high] += 1;
            this.tileCountsBySuit[tile.low] += 1;
        }

        // First play of hand - record as salida
        if (leftEnd === null) {
            this.playerSalida[playerIndex] = tile.isDouble() ? tile.high : tile.high;
            this.signaledSuits[playerIndex] = this.playerSalida[playerIndex];
            return;
        }

        this._sendWithheldDouble(playerIndex, tile, (end === 'left') ? leftEnd : rightEnd);

        // Analyze play choice for inferences
        this.analyzePlayChoice(playerIndex, tile, end, leftEnd, rightEnd);
    }

    /**
     * The public situation a player is in with respect to the double of
     * `suit`, which decides how much not playing it says (docs/DESIGN.md 0i):
     *   'partnerOutAhead' — the partner has passed on the suit and has no
     *                       more tiles left than the player;
     *   'partnerOnSuit'   — the partner's signaled suit is this one;
     *   'ordinary'        — anything else.
     * @param {number} playerIndex
     * @param {number} suit - 0-6
     * @param {number} playerTiles - tiles the player holds once the play is made
     * @param {number} partnerTiles - tiles the partner holds
     */
    doubleHoldSituation(playerIndex, suit, playerTiles, partnerTiles) {
        const partner = GameState.getPartner(playerIndex);
        if (this.inferredDeadSuits[partner].has(suit)) {
            return partnerTiles <= playerTiles ? 'partnerOutAhead' : 'ordinary';
        }
        return this.signaledSuits[partner] === suit ? 'partnerOnSuit' : 'ordinary';
    }

    /**
     * Withheld-double clue: a non-double played onto an end `suit` while the
     * double of that suit is still out. The double was playable, so the
     * player doesn't hold it or chose to keep it. Sent to every view; each
     * reads it through its own withheldDouble tables.
     * @private
     */
    _sendWithheldDouble(playerIndex, tile, suit) {
        if (!this.playerViews || !this.handTracker || tile.isDouble()) return;
        const tracker = this.handTracker;
        if (tracker.playedTiles.has(`${suit}-${suit}`)) return;
        // Tile counts once this play is made, whichever of SmartAI and the
        // HandTracker hears about it first.
        const playerTiles = tracker.tileCounts[playerIndex] - (tracker.playedTiles.has(tile.toKey()) ? 0 : 1);
        const partnerTiles = tracker.tileCounts[GameState.getPartner(playerIndex)];
        const situation = this.doubleHoldSituation(playerIndex, suit, playerTiles, partnerTiles);
        for (const view of this.playerViews) {
            view.applyWithheldDouble(playerIndex, suit, situation);
        }
    }

    /**
     * Analyze a player's choice to make inferences about their hand.
     */
    analyzePlayChoice(playerIndex, tile, end, leftEnd, rightEnd) {
        // If both ends were the same, no choice was made
        if (leftEnd === rightEnd) return;

        // Which end did they play on?
        const playedOn = (end === 'left') ? leftEnd : rightEnd;
        const avoided = (end === 'left') ? rightEnd : leftEnd;

        // Get this player's signaled suit (before any updates)
        const signaledSuit = this.signaledSuits[playerIndex];

        // INFERENCE 0: CUADRAR - squaring the board is a strong suit signal
        // Cuadrar happens when the new end value introduced equals the other end
        // (doubles can never create cuadrar from a non-cuadrar board)
        let isCuadrar = false;
        if (!tile.isDouble()) {
            const newEndValue = tile.getOtherValue(playedOn);
            if (newEndValue === avoided) {
                isCuadrar = true;
                // Override signaled suit — cuadrar is a stronger commitment than salida
                this.signaledSuits[playerIndex] = avoided;
                // If they cuadrar on a previously killed suit, the earlier inference
                // was likely wrong — restore signal reliability and reset soft evidence
                if (this.killedOwnSuit[playerIndex] && signaledSuit === avoided) {
                    this.killedOwnSuit[playerIndex] = false;
                    this.suitSkipCount[playerIndex][avoided] = 0;
                }
            }
        }

        // INFERENCE 1: If they avoided their own signaled suit, they might be out
        // Only applies if the tile COULD have played on the signaled suit end
        // (i.e., the tile has a value matching the avoided end)
        // Skip if this was a cuadrar — cuadrar on the signaled suit reinforces it,
        // and cuadrar on a different suit updates the signal rather than killing it
        if (!isCuadrar &&
            signaledSuit !== null &&
            avoided === signaledSuit &&
            playedOn !== signaledSuit &&
            tile.hasValue(avoided)) {
            // They had a choice to play on their signaled suit but chose not to
            // Mark signal as unreliable; accumulate soft evidence (not a hard inference)
            this.killedOwnSuit[playerIndex] = true;
            this.suitSkipCount[playerIndex][signaledSuit]++;
        }

        // Compute partner context (shared by INFERENCE 2, 2b, and 2c below)
        const partnerIndex = GameState.getPartner(playerIndex);
        const partnerSuit = this.signaledSuits[partnerIndex];

        // INFERENCE 2: General end-choice soft evidence
        // Every time a player ends up NOT playing on the avoided end, it is soft
        // evidence they may lack tiles for that suit. Weighted by team context:
        //   - Playing on partner's suit end (expected team support) → skip, no new info
        //   - Avoiding partner's suit end (surprising choice) → stronger evidence (+1)
        //   - Neither end is partner's suit (neutral) → moderate evidence (+0.5)
        //
        // Guards:
        //   - Skip if suit already confirmed absent via pass (no new information)
        //   - Skip if suit nearly dead (≤1 tile remaining — unremarkable not to have it)
        //   - Skip if cuadrar (the play IS on the avoided end's value, introduced as newEnd)
        if (!isCuadrar && !this.inferredDeadSuits[playerIndex].has(avoided)) {
            const remainingInAvoided = this.getRemainingInSuit(avoided);
            if (remainingInAvoided >= 2) {
                if (playedOn === partnerSuit) {
                    // Expected team play — not informative about avoided suit
                } else if (avoided === partnerSuit) {
                    // Surprising: avoided partner's suit end — stronger soft evidence
                    this.suitSkipCount[playerIndex][avoided] += 1;
                } else {
                    // Neutral — moderate soft evidence
                    this.suitSkipCount[playerIndex][avoided] += 0.5;
                }

                // INFERENCE 2b: Team-contextual affinity signal to PlayerViews.
                // Replaces the context-free 0.85× that PlayerView.recordPlayObservation()
                // previously applied for end-avoidance — now weighted by partnership context:
                //   playedOn === partnerSuit → 1.0 (expected play, no negative signal)
                //   avoided === partnerSuit  → 0.70 (surprising avoidance, stronger signal)
                //   neutral                  → 0.85 (standard signal)
                // Gated by this.avoidSignal (off — see the constructor).
                if (this.playerViews && this.avoidSignal) {
                    const multiplier = (playedOn === partnerSuit) ? 1.0
                                     : (avoided === partnerSuit)  ? 0.70
                                     : 0.85;
                    if (multiplier !== 1.0) {
                        for (const view of this.playerViews) {
                            view.applyAffinitySignal(playerIndex, avoided, multiplier, 'avoid');
                        }
                    }
                }
            }
        }

        // INFERENCE 2c: Cuadrar affinity boost.
        // recordPlayObservation() already applies 1.2× for the value introduced;
        // cuadrar is a stronger commitment (both ends now show that value) so we
        // add an extra 1.3× on top — combined effect ≈ 1.56× for the cuadrar suit.
        if (isCuadrar && this.playerViews) {
            for (const view of this.playerViews) {
                view.applyAffinitySignal(playerIndex, avoided, 1.3, 'cuadrar');
            }
        }

        // INFERENCE 3: Update their signaled suit based on what they're playing
        // Skip if cuadrar already updated the signal
        if (!isCuadrar && !tile.isDouble()) {
            const newEnd = tile.getOtherValue(playedOn);
            if (newEnd !== -1 && this.signaledSuits[playerIndex] === null) {
                // First non-double play, establish signal with the value introduced
                this.signaledSuits[playerIndex] = newEnd;
            }
        }
    }

    /**
     * Record when a player passes.
     */
    recordPass(playerIndex, leftEnd, rightEnd) {
        // Player couldn't play on either end
        this.inferredDeadSuits[playerIndex].add(leftEnd);
        if (rightEnd !== leftEnd) {
            this.inferredDeadSuits[playerIndex].add(rightEnd);
        }
    }

    /**
     * Check if a suit is "dead" (all 7 tiles played).
     */
    isSuitDead(suit) {
        return this.suitCounts[suit] >= 7;
    }

    /**
     * Check if a suit is "nearly dead" (6 tiles played, only 1 left).
     */
    isSuitNearlyDead(suit) {
        return this.suitCounts[suit] >= 6;
    }

    /**
     * Get remaining tiles in a suit.
     */
    getRemainingInSuit(suit) {
        return 7 - this.suitCounts[suit];
    }

    /**
     * Get remaining *tiles* (not faces) in a suit — i.e., the number of
     * unplayed tiles containing this value. Unlike getRemainingInSuit(), this
     * is correct after the suit's double has been played. Used by the
     * accurate firme detector. The same off-by-one bug exists in
     * getRemainingInSuit's callers (suitDominance, oppSuitAvoidance,
     * analyzePlayChoice) — they could migrate to this helper in a follow-up.
     */
    getRemainingTilesInSuit(suit) {
        return 7 - this.tileCountsBySuit[suit];
    }

    /**
     * Check if a player has hard-confirmed absence of a suit (from passes only).
     * For soft avoidance evidence use suitSkipCount[player][suit] directly.
     */
    playerLacksSuit(playerIndex, suit) {
        return this.inferredDeadSuits[playerIndex].has(suit);
    }

    /**
     * Choose the best move for the AI player.
     * Uses priority override system before falling back to weighted scoring.
     *
     * Priority order:
     * 1. Winning move (domino)
     * 2. Cerrar (close) when probability-weighted pip edge favors our team
     * 3. High-confidence blocking (cuadrar with P > 0.7)
     * 4. Partner support (first 8 plays)
     * 5. Weighted scoring (fallback)
     *
     * @param {GameState} gameState - The current game state
     * @param {number} playerIndex - Which player the AI is playing as
     * @returns {{tile: Tile, end: string, reasoning: string}|null}
     */
    chooseMove(gameState, playerIndex) {
        const hand = gameState.hands[playerIndex];
        const chain = gameState.chain;
        const mustPlayDoubleSix = gameState.isFirstHand && chain.isEmpty();
        const playerName = GameState.getPlayerName(playerIndex);

        // Use per-player view if available, fall back to shared HandTracker
        const activeView = this.playerViews?.[playerIndex] || this.handTracker;

        const validMoves = Rules.getValidMoves(hand, chain, mustPlayDoubleSix);

        // Debug: Start decision log
        const debugInfo = DEBUG_AI ? {
            player: playerName,
            playerIndex,
            tilesInHand: hand.size(),
            playCount: this.playCount,
            validMoves: validMoves.length,
            priorities: {},
            scoredMoves: [],
            chosen: null,
            chosenReason: ''
        } : null;

        if (validMoves.length === 0) {
            if (DEBUG_AI) {
                this._logDebug({ ...debugInfo, chosen: 'PASS', chosenReason: 'No valid moves' }, activeView);
            }
            this._emitDecision({ playerIndex, priority: 'pass', validMovesCount: 0, handSize: hand.size(), playCount: this.playCount });
            return null; // Must pass
        }

        if (validMoves.length === 1) {
            const move = { ...validMoves[0], ...because('reason.onlyMove') };
            if (DEBUG_AI) {
                debugInfo.chosen = validMoves[0].tile.toString();
                debugInfo.chosenReason = 'Only valid move';
                this._logDebug(debugInfo, activeView);
            }
            this._emitDecision({ playerIndex, priority: 'only-move', validMovesCount: 1, handSize: hand.size(), playCount: this.playCount });
            return move;
        }

        if (this.difficulties[playerIndex] === 'beginner') {
            return this._chooseMoveSimple(gameState, playerIndex);
        }

        // PRIORITY 1: Check for winning move (domino)
        const winningMove = this._findWinningMove(validMoves, hand);
        if (DEBUG_AI) {
            debugInfo.priorities.winningMove = winningMove ? winningMove.tile.toString() : null;
        }
        if (winningMove) {
            if (DEBUG_AI) {
                debugInfo.chosen = winningMove.tile.toString();
                debugInfo.chosenReason = 'PRIORITY 1: Winning move (domino)';
                this._logDebug(debugInfo, activeView);
            }
            this._emitDecision({ playerIndex, priority: 'winning', validMovesCount: validMoves.length, handSize: hand.size(), playCount: this.playCount });
            return { ...winningMove, ...because('reason.winning') };
        }

        // Pure-ISMCTS mode (0g.4): skip P2/P3/P4 so the tree search sees every
        // valid move and evaluates cerrar/block/support decisions in-tree.
        const pureISMCTS = this.ismctsPure[playerIndex] && this.difficulties[playerIndex] === 'master';

        // PRIORITY 2: Cerrar — close the game when probability-weighted pip edge favors us
        let cerrarMove = null;
        let excludeCerrar = false;
        if (!pureISMCTS) {
            ({ move: cerrarMove, excludeCerrar } = this._findCerrarMove(validMoves, gameState, playerIndex, chain, activeView));
        }
        if (DEBUG_AI) {
            debugInfo.priorities.cerrarMove = cerrarMove ? cerrarMove.tile.toString() : null;
            debugInfo.priorities.excludeCerrar = excludeCerrar;
        }
        if (cerrarMove) {
            if (DEBUG_AI) {
                debugInfo.scoredMoves = validMoves.map(move => {
                    const staticScore = this.scoreMove(move, gameState, playerIndex, activeView);
                    return {
                        tile: move.tile.toString(),
                        end: move.end,
                        staticTotal: staticScore.total,
                        factors: staticScore.factors,
                        isChosen: move.tile.equals(cerrarMove.tile) && move.end === cerrarMove.end
                    };
                }).sort((a, b) => b.staticTotal - a.staticTotal);
                debugInfo.chosen = cerrarMove.tile.toString();
                debugInfo.chosenReason = `PRIORITY 2: Cerrar (${cerrarMove.reasoning})`;
                this._logDebug(debugInfo, activeView);
            }
            return cerrarMove;
        }

        // If closing is unfavorable, exclude cerrar candidates from remaining evaluation
        const candidateMoves = excludeCerrar
            ? validMoves.filter(m => !this._willCerrar(m, chain))
            : validMoves;
        let evalMoves = candidateMoves.length > 0 ? candidateMoves : validMoves;

        // Matar la salida (docs/DESIGN.md 0l): against the other team's leader,
        // only the moves that cover the salida number stay in play — for the
        // P3/P4 priorities, the static scorer and, for Master, the search's
        // first move. Off by default (this.killSalida).
        const killSalida = this._killSalidaFilter(evalMoves, gameState, playerIndex, chain, activeView);
        if (killSalida) {
            const tally = this.killSalidaCounts[playerIndex];
            const key = killSalida.exception || 'applied';
            tally[key] = (tally[key] || 0) + 1;
            if (killSalida.moves) evalMoves = killSalida.moves;
        }
        if (DEBUG_AI) debugInfo.priorities.killSalida = killSalida;

        // PRIORITY 3: Check for high-confidence blocking opportunity
        const blockingMove = pureISMCTS ? null : this._findHighConfidenceBlock(evalMoves, gameState, playerIndex, chain, activeView);
        if (DEBUG_AI) {
            debugInfo.priorities.blockingMove = blockingMove ? {
                tile: blockingMove.tile.toString(),
                prob: blockingMove.blockProb
            } : null;
        }
        if (blockingMove) {
            if (DEBUG_AI) {
                debugInfo.scoredMoves = evalMoves.map(move => {
                    const staticScore = this.scoreMove(move, gameState, playerIndex, activeView);
                    return {
                        tile: move.tile.toString(),
                        end: move.end,
                        staticTotal: staticScore.total,
                        factors: staticScore.factors,
                        isChosen: move.tile.equals(blockingMove.tile) && move.end === blockingMove.end
                    };
                }).sort((a, b) => b.staticTotal - a.staticTotal);
                debugInfo.chosen = blockingMove.tile.toString();
                debugInfo.chosenReason = `PRIORITY 3: High-confidence block (P=${blockingMove.blockProb.toFixed(2)})`;
                this._logDebug(debugInfo, activeView);
            }
            this._emitDecision({ playerIndex, priority: 'block', validMovesCount: validMoves.length, blockProb: blockingMove.blockProb, blockType: blockingMove.blockType, pipAdvantage: blockingMove.pipAdvantage, handSize: hand.size(), playCount: this.playCount });
            return blockingMove;
        }

        // PRIORITY 4: Partner support in early game (first 8 plays)
        const partnerSupportMove = pureISMCTS ? null : this._findPartnerSupportMove(evalMoves, gameState, playerIndex, chain, activeView);
        if (DEBUG_AI) {
            debugInfo.priorities.partnerSupport = partnerSupportMove ? partnerSupportMove.tile.toString() : null;
            debugInfo.priorities.partnerSupportActive = this.playCount < 8;
        }
        if (partnerSupportMove && this.playCount < 8) {
            if (DEBUG_AI) {
                debugInfo.scoredMoves = evalMoves.map(move => {
                    const staticScore = this.scoreMove(move, gameState, playerIndex, activeView);
                    return {
                        tile: move.tile.toString(),
                        end: move.end,
                        staticTotal: staticScore.total,
                        factors: staticScore.factors,
                        isChosen: move.tile.equals(partnerSupportMove.tile) && move.end === partnerSupportMove.end
                    };
                }).sort((a, b) => b.staticTotal - a.staticTotal);
                debugInfo.chosen = partnerSupportMove.tile.toString();
                debugInfo.chosenReason = 'PRIORITY 4: Partner support (early game)';
                this._logDebug(debugInfo, activeView);
            }
            this._emitDecision({ playerIndex, priority: 'partner-support', validMovesCount: validMoves.length, handSize: hand.size(), playCount: this.playCount });
            return partnerSupportMove;
        }

        // FALLBACK: Score each move with static scoring + Monte Carlo
        const scoredMoves = evalMoves.map(move => {
            const staticScore = this.scoreMove(move, gameState, playerIndex, activeView);
            return {
                ...move,
                score: staticScore,
                staticTotal: staticScore.total,
                mcResult: null,
                finalScore: staticScore.total,
                reasoning: ''
            };
        });

        // Apply Monte Carlo evaluation if available
        let certainty = 0;
        if (this.difficulties[playerIndex] === 'master' && this.playerViews && this.handTracker) {
            // Master (v1.2.0+): run Information Set MCTS in the fallback path
            // and override the highest-scoring move with whatever ISMCTS picks.
            // Static scoring still runs above so decision instrumentation
            // (factor breakdowns, top-factor records) stays populated; only
            // the *selection* of the chosen move shifts from "highest static
            // score" to "most-visited at the ISMCTS root".
            const root = new ISMCTSGameState({
                realState: gameState,
                observerIndex: playerIndex,
                view: this.playerViews[playerIndex],
                handTracker: this.handTracker,
                rewardShaping: this.ismctsRewardShaping[playerIndex],
                tieToCloser: this.ismctsTieToCloser[playerIndex],
            });
            let exploration = this.ismctsExploration[playerIndex];
            if (this.ismctsExploreAuto[playerIndex]) {
                exploration *= Math.max(MIN_REWARD_RANGE, Math.min(1, root.rewardRange()));
            }
            const rootFilter = killSalida?.moves
                ? new Set(killSalida.moves.map(m => `${m.tile.toKey()}|${m.end}`))
                : null;
            const ismctsResult = ismcts(root, this.ismctsIterations, this.ismctsRolloutPolicy[playerIndex], exploration, rootFilter);
            const bestMoveKey = ismctsResult.bestMove;
            if (bestMoveKey && bestMoveKey !== 'pass') {
                for (const move of scoredMoves) {
                    if (`${move.tile.toKey()}|${move.end}` === bestMoveKey) {
                        // Large finite bump rather than Infinity so the
                        // downstream randomization filter (which computes
                        // `topScore - finalScore <= tol`) stays well-defined.
                        // Infinity - Infinity = NaN, and `NaN <= 5` is false,
                        // which would exclude this move from its own
                        // randomization band, leaving band empty and
                        // bestMove = undefined. v1.2.1 hotfix.
                        move.finalScore = 1e6;
                        Object.assign(move, because('reason.simulation'));
                        // Attach the root visit distribution so debug mode
                        // can render the ISMCTS confidence breakdown.
                        move.ismctsStats = ismctsResult.rootStats;
                        move.ismctsIterations = this.ismctsIterations;
                        break;
                    }
                }
            }
        } else if (this.useLookahead2[playerIndex] && this.monteCarloEvaluator) {
            // 2-ply lookahead variant: re-score against the most-likely deal,
            // accounting for the next opponent's adversarial best reply.
            const mostLikely = this._mostLikelyHands(gameState, playerIndex, activeView);
            for (const move of scoredMoves) {
                const laValue = this._lookahead2Value(move, gameState, playerIndex, mostLikely);
                move.lookaheadValue = laValue;
                move.finalScore = move.staticTotal + laValue;
            }
        } else if (this.monteCarloEvaluator && this.handTracker) {
            // Experienced (and the safety fallback for Master when playerViews
            // is somehow not set): blend static score with the adaptive Monte
            // Carlo evaluator. v1.1.x had a separate "light MC" override here
            // for experienced; that's been dropped — experienced now uses the
            // same default MC options that v1.1.x Master used.
            certainty = this.monteCarloEvaluator.calculateCertainty(gameState, gameState.chain, activeView);

            for (const move of scoredMoves) {
                const mcResult = this.monteCarloEvaluator.evaluateMove(move, gameState, playerIndex, activeView, {});
                move.mcResult = mcResult;

                // Blend static and MC scores based on certainty
                // Higher certainty = trust MC more
                // Normalize MC score to similar range as static (roughly -50 to 150)
                const normalizedMC = mcResult.score * 0.5;  // Scale factor

                move.finalScore = (1 - certainty) * move.staticTotal + certainty * normalizedMC;
            }
        }

        // Sort by final score descending
        scoredMoves.sort((a, b) => b.finalScore - a.finalScore);

        if (DEBUG_AI) {
            debugInfo.certainty = certainty;
            debugInfo.scoredMoves = scoredMoves.map(m => ({
                tile: m.tile.toString(),
                end: m.end,
                staticTotal: m.staticTotal,
                mcScore: m.mcResult ? m.mcResult.score.toFixed(1) : '-',
                finalScore: m.finalScore.toFixed(1),
                factors: m.score.factors
            }));
        }

        // Flexibility metric: how many moves are within a small band of the top
        // (i.e. how much "free" unpredictability is available at this decision).
        const topScore = scoredMoves[0].finalScore;
        const movesWithin5 = scoredMoves.filter(m => topScore - m.finalScore <= 5).length;
        const movesWithin10 = scoredMoves.filter(m => topScore - m.finalScore <= 10).length;

        // Optional move randomization: pick uniformly among moves within the
        // configured tolerance of the top score. Default tolerance 0 = best move.
        let bestMove = scoredMoves[0];
        const tol = this.randomizeTolerance[playerIndex];
        if (tol > 0 && scoredMoves.length > 1) {
            const band = scoredMoves.filter(m => topScore - m.finalScore <= tol);
            bestMove = band[Math.floor(Math.random() * band.length)];
        }
        // Use strategic explainer for rich reasoning
        bestMove.reasoningI18n = this.explainer.briefPhrase(
            bestMove,
            bestMove.score,
            gameState,
            playerIndex,
            this
        );
        bestMove.reasoning = say(bestMove.reasoningI18n);

        if (DEBUG_AI) {
            debugInfo.chosen = bestMove.tile.toString();
            const mcInfo = bestMove.mcResult ?
                ` | MC: ${bestMove.mcResult.score.toFixed(1)} (cert: ${(certainty * 100).toFixed(0)}%)` : '';
            if (bestMove.ismctsStats) {
                debugInfo.chosenReason = `MASTER FALLBACK: ISMCTS pick (${bestMove.ismctsIterations} iter) — factor table below is static-scorer context`;
                debugInfo.ismctsStats = bestMove.ismctsStats;
                debugInfo.ismctsIterations = bestMove.ismctsIterations;
            } else {
                debugInfo.chosenReason = `FALLBACK: Best combined score (${bestMove.finalScore.toFixed(1)})${mcInfo}`;
            }
            debugInfo.chosenExplanation = bestMove.reasoning;
            this._logDebug(debugInfo, activeView);
        }

        if (this.onDecision) {
            const topFactors = bestMove.score?.factors || {};
            let topFactor = null, topFactorValue = 0;
            for (const [k, v] of Object.entries(topFactors)) {
                if (Math.abs(v) > Math.abs(topFactorValue)) { topFactor = k; topFactorValue = v; }
            }
            const margin = scoredMoves.length > 1
                ? bestMove.finalScore - scoredMoves[1].finalScore
                : null;
            this._emitDecision({
                playerIndex,
                priority: 'fallback',
                validMovesCount: validMoves.length,
                topFactor,
                topFactorValue,
                scoreMargin: margin,
                topScore,
                movesWithin5,
                movesWithin10,
                certainty,
                usedMC: bestMove.mcResult !== null,
                handSize: hand.size(),
                playCount: this.playCount,
            });
        }

        return bestMove;
    }

    _emitDecision(record) {
        if (this.onDecision) this.onDecision(record);
    }

    /**
     * Build a single most-likely full deal: assign each unknown tile to the
     * player with the highest marginal probability, respecting tile counts.
     * The viewer keeps their real hand. Returns Map<playerIndex, Hand> for the
     * three non-viewer players.
     * @private
     */
    _mostLikelyHands(gameState, playerIndex, view) {
        const src = view || this.handTracker;
        const locations = src.knownLocations || this.handTracker.knownLocations;
        const players = [0, 1, 2, 3].filter(p => p !== playerIndex);
        const target = new Map(players.map(p => [p, this.handTracker.tileCounts[p]]));
        const hands = new Map(players.map(p => [p, new Hand()]));

        const unknown = [];
        for (const tile of this.handTracker.allTiles) {
            if (locations.get(tile.toKey()) === 'unknown') unknown.push(tile);
        }

        // Greedy: assign the most-confident (tile, player) pairings first.
        const cands = [];
        for (const tile of unknown) {
            for (const p of players) {
                const pr = src.getProbability(p, tile);
                if (pr > 0) cands.push({ tile, p, pr });
            }
        }
        cands.sort((a, b) => b.pr - a.pr);

        const assigned = new Set();
        for (const c of cands) {
            const key = c.tile.toKey();
            if (assigned.has(key)) continue;
            if (hands.get(c.p).size() >= target.get(c.p)) continue;
            hands.get(c.p).add(c.tile);
            assigned.add(key);
        }
        // Fill any leftover unknown tiles (capacity edge cases) into any open seat.
        for (const tile of unknown) {
            if (assigned.has(tile.toKey())) continue;
            for (const p of players) {
                if (hands.get(p).size() < target.get(p)) {
                    hands.get(p).add(tile);
                    assigned.add(tile.toKey());
                    break;
                }
            }
        }

        return hands;
    }

    /**
     * 2-ply lookahead value for a candidate move: apply the move on the
     * most-likely deal, then let the next opponent pick their adversarial best
     * reply (the one minimizing our team's position), and return the resulting
     * position value from our perspective. Terminal outcomes after our move are
     * scored directly.
     * @private
     */
    _lookahead2Value(move, gameState, playerIndex, mostLikelyHands) {
        const mce = this.monteCarloEvaluator;
        const simState = mce.createSimulatedState(gameState, mostLikelyHands, playerIndex);
        mce.applyMove(simState, playerIndex, move);

        // Terminal check after our move.
        for (let p = 0; p < 4; p++) {
            if (simState.hands[p].isEmpty()) {
                return mce.evaluateOutcome({ type: 'domino', winner: p, state: simState }, playerIndex);
            }
        }
        if (simState.chain.isClosed && simState.chain.isClosed()) {
            return mce.evaluateOutcome({ type: 'blocked', state: simState }, playerIndex);
        }

        // Next opponent's adversarial reply.
        const nextPlayer = simState.currentPlayer; // (playerIndex + 1) % 4 — always an opponent
        const replies = Rules.getValidMoves(simState.hands[nextPlayer], simState.chain, false);
        if (replies.length === 0) {
            // Opponent must pass; evaluate position as-is.
            return mce.evaluatePosition(simState, playerIndex);
        }

        let worstForUs = Infinity;
        for (const reply of replies) {
            const branch = this._cloneSimState(simState);
            mce.applyMove(branch, nextPlayer, reply);
            let value;
            const dominoer = branch.hands.findIndex(h => h.isEmpty());
            if (dominoer >= 0) {
                value = mce.evaluateOutcome({ type: 'domino', winner: dominoer, state: branch }, playerIndex);
            } else {
                value = mce.evaluatePosition(branch, playerIndex);
            }
            if (value < worstForUs) worstForUs = value;
        }
        return worstForUs;
    }

    /** Deep-clone a simulated state (hands + chain). @private */
    _cloneSimState(s) {
        return {
            hands: s.hands.map(h => h.clone()),
            chain: s.chain.clone(),
            currentPlayer: s.currentPlayer,
            passHistory: s.passHistory ? s.passHistory.map(set => new Set(set)) : [],
            consecutivePasses: s.consecutivePasses,
            gamePhase: s.gamePhase,
        };
    }

    /**
     * Simplified move selection for Beginner difficulty.
     * Only uses own hand + chain. Scores by how many remaining tiles connect
     * to the new open end after the move. Tie-break: higher pip count.
     * @private
     */
    _chooseMoveSimple(gameState, playerIndex) {
        const hand = gameState.hands[playerIndex];
        const chain = gameState.chain;
        const validMoves = Rules.getValidMoves(hand, chain);
        if (!validMoves.length) return null;
        if (validMoves.length === 1) return { ...validMoves[0], ...because('reason.onlyMove') };

        let best = validMoves[0], bestScore = -Infinity;
        for (const move of validMoves) {
            const playedValue = chain.isEmpty() ? null
                : (move.end === 'left' ? chain.leftEnd : chain.rightEnd);
            const newEnd = move.tile.isDouble() ? move.tile.high
                : (playedValue === move.tile.high ? move.tile.low : move.tile.high);
            const connecting = hand.getTiles()
                .filter(t => t !== move.tile && (t.high === newEnd || t.low === newEnd)).length;
            const score = connecting + move.tile.pipCount() * 0.1;
            if (score > bestScore) { bestScore = score; best = move; }
        }
        return { ...best, ...because('reason.beginner') };
    }

    /**
     * Log debug information to console
     * @private
     */
    _logDebug(info, activeView) {
        const playerColors = {
            0: '#00d4ff', // You - cyan
            1: '#ff6b6b', // Opp 1 - coral
            2: '#22c55e', // Partner - green
            3: '#ffa500'  // Opp 2 - orange
        };
        const color = playerColors[info.playerIndex] || '#fff';
        const src = activeView || this.handTracker;

        console.group(`%c🎲 AI Decision: ${info.player}`, `color: ${color}; font-weight: bold`);

        // Show whose view is being used
        if (activeView && activeView.playerIndex !== undefined) {
            const viewNames = ['You', 'Opp 1', 'Partner', 'Opp 2'];
            console.log(`%cView: ${viewNames[activeView.playerIndex]}`, 'color: #c084fc; font-style: italic');
        }

        // Basic info
        console.log(`Play #${info.playCount + 1} | Tiles in hand: ${info.tilesInHand} | Valid moves: ${info.validMoves}`);

        // Priority checks
        console.group('Priority Checks');
        console.log(`1. Winning move: ${info.priorities.winningMove || 'No'}`);
        console.log(`2. Cerrar: ${info.priorities.cerrarMove
            ? `Yes - ${info.priorities.cerrarMove}`
            : info.priorities.excludeCerrar ? 'Excluded (pip disadvantage)' : 'No'}`);
        console.log(`3. High-confidence block: ${info.priorities.blockingMove ?
            `Yes - ${info.priorities.blockingMove.tile} (P=${info.priorities.blockingMove.prob.toFixed(2)})` : 'No'}`);
        console.log(`4. Partner support: ${info.priorities.partnerSupport || 'No'} ${
            info.priorities.partnerSupportActive === false ? '(disabled after play 8)' : ''}`);
        const ks = info.priorities.killSalida;
        if (ks) {
            console.log(`5. Matar la salida (${ks.suit}, leader seat ${ks.leader}): ${ks.moves
                ? `Yes - ${ks.moves.map(m => `${m.tile.toString()} ${m.end}`).join(', ')}`
                : `Skipped (${ks.exception})`}`);
        }
        console.groupEnd();

        // Certainty info (if Monte Carlo was used)
        if (info.certainty !== undefined) {
            console.log(`%cMonte Carlo: Certainty ${(info.certainty * 100).toFixed(1)}%`, 'color: #ffd93d');
        }

        // Probability view from active perspective
        if (src && info.playerIndex !== undefined) {
            console.groupCollapsed('Tile Probability View');

            // Show dead suits per player
            const playerNames = ['You', 'Opp 1', 'Partner', 'Opp 2'];
            const deadSuitsInfo = {};
            for (let p = 0; p < 4; p++) {
                const dead = Array.from(src.deadSuits[p]);
                if (dead.length > 0) {
                    deadSuitsInfo[playerNames[p]] = dead.sort().join(', ');
                }
            }
            if (Object.keys(deadSuitsInfo).length > 0) {
                console.log('Dead suits (from passes):');
                console.table(deadSuitsInfo);
            }

            // Suit affinity table (if activeView has affinities)
            if (activeView && activeView.getAffinities) {
                const affinities = activeView.getAffinities();
                const affinityTable = [];
                let hasNonDefault = false;
                for (let suit = 0; suit <= 6; suit++) {
                    const row = { 'Suit': suit };
                    for (let p = 0; p < 4; p++) {
                        const val = affinities[p][suit];
                        if (val !== 1.0) hasNonDefault = true;
                        row[playerNames[p]] = val === 1.0 ? '-' : val.toFixed(2);
                    }
                    affinityTable.push(row);
                }
                if (hasNonDefault) {
                    console.log('%cSuit Affinities (Bayesian):', 'color: #c084fc');
                    console.table(affinityTable);
                }
            }

            // Suit distribution: estimated count per suit per player
            const suitTable = [];
            for (let suit = 0; suit <= 6; suit++) {
                const row = { 'Suit': suit };
                const remaining = this.getRemainingInSuit(suit);
                row['Remaining'] = remaining;
                for (let p = 0; p < 4; p++) {
                    if (p === info.playerIndex) {
                        // Viewer: exact count from own hand
                        row[playerNames[p]] = '(self)';
                    } else {
                        row[playerNames[p]] = Math.round(this._estimateSuitCount(p, suit, undefined, src) * 10) / 10;
                    }
                }
                suitTable.push(row);
            }
            console.log('Estimated suit counts per player:');
            console.table(suitTable);

            // Most likely tiles per other player
            for (let p = 0; p <= 3; p++) {
                if (p === info.playerIndex) continue;
                const facts = src.getKnownFacts(p);
                const likely = src.getMostLikely(p, facts.tileCount);
                if (likely.length > 0) {
                    console.groupCollapsed(`${playerNames[p]} (${facts.tileCount} tiles, ${facts.possibleTileCount} possible)`);
                    console.table(likely.map(t => ({
                        'Tile': t.tile.toString(),
                        'P': Math.round(t.probability * 100) + '%'
                    })));
                    console.groupEnd();
                }
            }
            console.groupEnd();
        }

        // Scored moves table
        if (info.scoredMoves && info.scoredMoves.length > 0) {
            const hasMC = info.scoredMoves[0].mcScore !== undefined;
            const isPriorityChoice = info.scoredMoves[0].isChosen !== undefined;
            const label = isPriorityChoice ? 'All Move Scores (priority override active)' :
                          `Move Scores (sorted by ${hasMC ? 'final' : 'static'} score)`;
            console.group(label);

            if (hasMC) {
                // Show combined static + MC scores
                console.table(info.scoredMoves.map(m => ({
                    'Move': `${m.tile} (${m.end})${m.isChosen ? ' ✓' : ''}`,
                    'Static': m.staticTotal,
                    'MC': m.mcScore,
                    'Final': m.finalScore,
                    'Domin': Math.round(m.factors.suitDominance),
                    'Dbl': m.factors.doubleManagement,
                    'Partn': m.factors.partnerSupport,
                    'Own': m.factors.ownSuitProtection,
                    'Firme': m.factors.firmeProtection,
                    'OppSt': m.factors.oppSuitAvoidance,
                    'Block': m.factors.blockingPotential,
                    'Pip': Math.round(m.factors.pipManagement * 10) / 10,
                    'Flex': m.factors.handFlexibility,
                    'Pace': m.factors.paceControl
                })));
            } else {
                // Show static scores only
                console.table(info.scoredMoves.map(m => ({
                    'Move': `${m.tile} (${m.end})${m.isChosen ? ' ✓' : ''}`,
                    'Total': m.total || m.staticTotal,
                    'Domin': Math.round(m.factors.suitDominance),
                    'Dbl': m.factors.doubleManagement,
                    'Partn': m.factors.partnerSupport,
                    'Own': m.factors.ownSuitProtection,
                    'Firme': m.factors.firmeProtection,
                    'OppSt': m.factors.oppSuitAvoidance,
                    'Block': m.factors.blockingPotential,
                    'Pip': Math.round(m.factors.pipManagement * 10) / 10,
                    'Flex': m.factors.handFlexibility,
                    'Pace': m.factors.paceControl
                })));
            }
            console.groupEnd();
        }

        // ISMCTS visit distribution (v1.2.5): shown when the master fallback
        // picked the move via Information Set MCTS. Tells you whether the
        // search was a clear winner or a close call.
        if (info.ismctsStats && info.ismctsStats.length > 0) {
            console.group(`%c🌳 ISMCTS @ ${info.ismctsIterations} iter — root visit distribution`, 'color: #c084fc; font-weight: bold');
            const total = info.ismctsStats.reduce((s, e) => s + e.visits, 0) || 1;
            console.table(info.ismctsStats.slice(0, 10).map((e, i) => ({
                rank: i + 1,
                move: e.move,
                visits: e.visits,
                pct: `${((e.visits / total) * 100).toFixed(1)}%`,
                winRate: `${(e.winRate * 100).toFixed(1)}%`,
            })));
            // Quick read on decisiveness: ratio of top two visit counts.
            if (info.ismctsStats.length >= 2) {
                const top = info.ismctsStats[0].visits;
                const second = info.ismctsStats[1].visits;
                const ratio = second > 0 ? (top / second).toFixed(2) : '∞';
                const verdict = ratio === '∞' || ratio >= 2 ? 'decisive' :
                                ratio >= 1.5 ? 'clear' :
                                ratio >= 1.2 ? 'modest' : 'close call';
                console.log(`%cTop:runner-up visit ratio: ${ratio}× (${verdict})`, 'color: #888; font-style: italic');
            }
            console.groupEnd();
        }

        // Final decision
        console.log(`%c→ Chosen: ${info.chosen} | ${info.chosenReason}`, 'color: #22c55e; font-weight: bold');
        if (info.chosenExplanation) {
            console.log(`  Explanation: ${info.chosenExplanation}`);
        }

        console.groupEnd();
    }

    /**
     * Matar la salida (docs/DESIGN.md 0l). The hand's leader is whoever made
     * the salida; while their salida number S shows on an end, the leader
     * almost never passes. The leader's two opponents therefore cover S
     * ("kill the hand") unless one of Mario's four exceptions applies:
     *   leaderBehind — the leader is no longer ahead of both players on my
     *                  team in the race to domino (fewer tiles; on a tie,
     *                  whoever plays sooner);
     *   partnerSuit  — every covering tile would show the number the
     *                  leader's partner has signaled;
     *   hangDouble   — I have fewer tiles than my partner and a double I
     *                  can play now has only one or two other tiles of its
     *                  number still out (KILL_SALIDA_DOUBLE_RISK_MAX);
     *   firme / teamOwns — I hold every remaining S, or the remaining S
     *                  tiles are all with my team with probability
     *                  ≥ KILL_SALIDA_TEAM_OWNS_PROB (the open S then makes
     *                  the leader pass, so it is ours to keep).
     * Covering means leaving fewer ends on S than now (with S on both ends,
     * covering one). Moves that close the board stay allowed: a close ends
     * the hand, so the leader's number no longer matters.
     *
     * @param {Array<{tile, end}>} moves - candidate moves (≥ 2 to filter)
     * @param {GameState} gameState
     * @param {number} playerIndex
     * @param {Chain} chain
     * @param {PlayerView|HandTracker} view - the seat's view
     * @returns {null|{suit:number, leader:number, moves?:Array, exception?:string}}
     *          null when the rule has nothing to say (off, not the leader's
     *          opponent, S not showing or already given up, nothing covers it,
     *          or every move covers it); `moves` when it restricts the
     *          choice; `exception` when it applies but steps aside.
     * @private
     */
    _killSalidaFilter(moves, gameState, playerIndex, chain, view) {
        if (!this.killSalida[playerIndex] || chain.isEmpty() || moves.length < 2) return null;
        const leader = this.playerSalida.findIndex(s => s !== null);
        if (leader === -1 || leader % 2 === playerIndex % 2) return null;
        const suit = this.playerSalida[leader];
        const onSuit = (l, r) => (l === suit ? 1 : 0) + (r === suit ? 1 : 0);
        const showing = onSuit(chain.leftEnd, chain.rightEnd);
        if (showing === 0) return null;
        // The leader passed on it, or chose not to play it when they could.
        if (this.inferredDeadSuits[leader].has(suit)) return null;
        if (this.killedOwnSuit[leader] && this.signaledSuits[leader] === suit) return null;

        const options = moves.map(m => {
            const { newLeftEnd, newRightEnd } = this._getEndsAfterPlay(m, chain);
            return { move: m, left: onSuit(newLeftEnd, newRightEnd) };
        });
        const fewest = Math.min(...options.map(o => o.left));
        if (fewest >= showing) return null; // nothing I can play covers it
        const covers = options.filter(o => o.left === fewest).map(o => o.move);
        if (covers.length === moves.length) return null; // every move covers it

        const found = { suit, leader };
        const hand = gameState.hands[playerIndex];
        const tilesOf = p => gameState.hands[p].size();
        const partner = GameState.getPartner(playerIndex);
        const leaderPartner = GameState.getPartner(leader);

        // 3. leaderBehind. Plays until a player could domino, counting from
        // now with this move made: their next turn is d plays away (mine is
        // 4), then one tile per round.
        const finish = (p, tiles) => ((p - playerIndex + 4) % 4 || 4) + 4 * (tiles - 1);
        const leaderFinish = finish(leader, tilesOf(leader));
        if (!(leaderFinish < finish(playerIndex, hand.size() - 1)
              && leaderFinish < finish(partner, tilesOf(partner)))) {
            return { ...found, exception: 'leaderBehind' };
        }

        // 2. partnerSuit — the number each covering tile leaves on its end.
        const partnerSuit = this.signaledSuits[leaderPartner];
        if (partnerSuit !== null && partnerSuit !== suit && !this.killedOwnSuit[leaderPartner]
            && covers.every(m => m.tile.getOtherValue(m.end === 'left' ? chain.leftEnd : chain.rightEnd) === partnerSuit)) {
            return { ...found, exception: 'partnerSuit' };
        }

        // Tiles of a number neither played nor in my hand.
        const outThere = value => this.getRemainingTilesInSuit(value) - this.countSuitInHand(hand, value);

        // 4. hangDouble — only when I'm my team's runner (fewer tiles; a tie
        // goes to covering).
        if (hand.size() < tilesOf(partner)) {
            for (const m of moves) {
                if (!m.tile.isDouble() || m.tile.high === suit) continue;
                const out = outThere(m.tile.high);
                if (out >= 1 && out <= KILL_SALIDA_DOUBLE_RISK_MAX) return { ...found, exception: 'hangDouble' };
            }
        }

        // 1. firme / teamOwns.
        if (outThere(suit) === 0) return { ...found, exception: 'firme' };
        if (typeof view?.getPlayersLackValueProbability === 'function'
            && view.getPlayersLackValueProbability([leader, leaderPartner], suit) >= KILL_SALIDA_TEAM_OWNS_PROB) {
            return { ...found, exception: 'teamOwns' };
        }

        const allowed = moves.filter(m => covers.includes(m) || this._willCerrar(m, chain));
        return { ...found, moves: allowed };
    }

    /**
     * Check whether a move would legally close (cerrar) the game.
     * Closing requires: both ends equal the same value after play AND that value
     * is dead (all 7 tiles with that value are on the chain).
     * @private
     */
    _willCerrar(move, chain) {
        if (chain.isEmpty()) return false;
        const { newLeftEnd, newRightEnd } = this._getEndsAfterPlay(move, chain);
        if (newLeftEnd !== newRightEnd) return false;
        // chain.countValue counts every tile (including doubles) as 1 for each of its
        // values, so playing this tile adds exactly 1 more instance of newLeftEnd.
        return chain.countValue(newLeftEnd) + 1 >= 7;
    }

    /**
     * Evaluate whether to cerrar (close) when a closing move exists.
     * Uses probability-weighted expected pip counts (Σ pipCount(t) × P(player holds t))
     * to estimate the team pip edge without needing to see opponents' cards.
     *
     * Returns:
     *   { move, excludeCerrar: false }  — a specific cerrar move to play
     *   { move: null, excludeCerrar: true }  — cerrar is bad; caller should filter it out
     *   { move: null, excludeCerrar: false } — too close to call; let normal scoring decide
     * @private
     */
    _findCerrarMove(validMoves, gameState, playerIndex, chain, view) {
        const cerrarMoves = validMoves.filter(m => this._willCerrar(m, chain));
        if (cerrarMoves.length === 0) return { move: null, excludeCerrar: false };

        const src = view || this.handTracker;
        const { pipAdvantage } = src
            ? this._estimateTeamPips(gameState, playerIndex, src)
            : { pipAdvantage: 0 };
        // pipAdvantage = E[oppTeamPips] - E[myTeamPips]; positive means we hold fewer pips

        const opponents = this.getOpponents(playerIndex);
        const minOppTiles = Math.min(
            gameState.hands[opponents[0]].size(),
            gameState.hands[opponents[1]].size()
        );

        if (DEBUG_AI) {
            console.log(
                `%c  Cerrar eval: expected pip edge ${pipAdvantage >= 0 ? '+' : ''}${Math.round(pipAdvantage)} | min opp tiles: ${minOppTiles}`,
                'color: #ffd93d'
            );
        }

        // Require a small minimum edge to avoid closing on near-ties (floating point noise)
        const MIN_EDGE = 3;

        if (pipAdvantage >= MIN_EDGE) {
            const best = cerrarMoves[0];
            this._pendingCerrar = { playerIndex, expectedPipEdge: pipAdvantage, defensive: false };
            return {
                move: { ...best, ...because('reason.cerrar', Math.round(pipAdvantage)) },
                excludeCerrar: false
            };
        }

        if (pipAdvantage < -MIN_EDGE) {
            if (minOppTiles <= 2) {
                // Opponent is about to domino — defensive close beats conceding the hand
                const best = cerrarMoves[0];
                this._pendingCerrar = { playerIndex, expectedPipEdge: pipAdvantage, defensive: true };
                return {
                    move: { ...best, ...because('reason.cerrarDefensive', minOppTiles, Math.round(pipAdvantage)) },
                    excludeCerrar: false
                };
            }
            // Unfavorable: suppress cerrar moves so normal scoring ignores them
            return { move: null, excludeCerrar: true };
        }

        // Edge within ±MIN_EDGE: no strong signal, let weighted scoring decide
        return { move: null, excludeCerrar: false };
    }

    /**
     * Record the actual outcome of the pending cerrar decision.
     * Called from main.js when a hand ends with reason === 'closed'.
     *
     * @param {object} handData  - data from onHandEnd (winningTeam, points)
     * @param {Hand[]} hands     - final hands array (for actual pip counts)
     */
    finalizeCerrarOutcome(handData, hands) {
        if (!this._pendingCerrar) return;

        const { playerIndex, expectedPipEdge, defensive } = this._pendingCerrar;
        this._pendingCerrar = null;

        const closingTeam = GameState.getTeam(playerIndex);
        const won = handData.winningTeam === closingTeam;

        const team0Pips = hands[0].pipCount() + hands[2].pipCount();
        const team1Pips = hands[1].pipCount() + hands[3].pipCount();
        // actualPipEdge: E[opp] - E[mine], same sign convention as expectedPipEdge
        const actualPipEdge = closingTeam === 0
            ? team1Pips - team0Pips
            : team0Pips - team1Pips;

        const entry = {
            player: GameState.getPlayerName(playerIndex),
            expectedPipEdge,
            actualPipEdge,
            delta: actualPipEdge - expectedPipEdge,
            won,
            points: won ? handData.points : -handData.points,
            defensive
        };

        this.cerrarLog.push(entry);

        if (DEBUG_AI) {
            const sign = v => (v >= 0 ? '+' : '') + Math.round(v);
            const status = won ? '%c✓ WON' : '%c✗ LOST';
            const color = won ? 'color:#22c55e;font-weight:bold' : 'color:#ff6b6b;font-weight:bold';
            console.log(
                `%c🔒 Cerrar outcome [${entry.player}${defensive ? ' DEFENSIVE' : ''}]: ` +
                `${status} ${sign(entry.points)} pts | ` +
                `predicted edge ${sign(expectedPipEdge)} | actual ${sign(actualPipEdge)} | Δ ${sign(entry.delta)}`,
                'color:#ffd93d', color
            );
        }
    }

    /**
     * Log a summary of all cerrar decisions taken this match.
     * Only prints in ?debug=ai mode.
     */
    logCerrarSummary() {
        if (!DEBUG_AI || this.cerrarLog.length === 0) return;

        const wins = this.cerrarLog.filter(e => e.won).length;
        const avgExpected = this.cerrarLog.reduce((s, e) => s + e.expectedPipEdge, 0) / this.cerrarLog.length;
        const avgActual  = this.cerrarLog.reduce((s, e) => s + e.actualPipEdge, 0)  / this.cerrarLog.length;
        const avgDelta   = this.cerrarLog.reduce((s, e) => s + e.delta, 0)           / this.cerrarLog.length;
        const sign = v => (v >= 0 ? '+' : '') + v.toFixed(1);

        console.group('%c🔒 Cerrar Decision Summary', 'color:#ffd93d;font-weight:bold');
        console.table(this.cerrarLog.map(e => ({
            'Player':      e.player,
            'Defensive':   e.defensive ? 'Yes' : '',
            'Won':         e.won ? '✓' : '✗',
            'Points':      (e.points >= 0 ? '+' : '') + e.points,
            'Exp edge':    sign(e.expectedPipEdge),
            'Act edge':    sign(e.actualPipEdge),
            'Δ (act-pred)': sign(e.delta)
        })));
        console.log(
            `Total: ${this.cerrarLog.length} cerrar(s) | ` +
            `W/L: ${wins}/${this.cerrarLog.length - wins} | ` +
            `Avg expected edge: ${sign(avgExpected)} | Avg actual: ${sign(avgActual)} | Avg Δ: ${sign(avgDelta)}`
        );
        console.groupEnd();
    }

    /**
     * Find a winning move (playing last tile)
     * @private
     */
    _findWinningMove(validMoves, hand) {
        if (hand.size() !== 1) return null;

        // If we only have one tile, any valid move is a winning move
        return validMoves.length > 0 ? validMoves[0] : null;
    }

    /**
     * Estimate pip counts for each team using probability distributions.
     * Own hand is exact; other players are estimated from the active view.
     * @param {GameState} gameState
     * @param {number} playerIndex
     * @param {PlayerView|HandTracker} [view] - Probability source
     * @returns {{myTeamPips: number, oppTeamPips: number, pipAdvantage: number}}
     */
    _estimateTeamPips(gameState, playerIndex, view) {
        const src = view || this.handTracker;
        const partnerIndex = GameState.getPartner(playerIndex);
        const opponents = this.getOpponents(playerIndex);

        // Own hand: exact count
        const myPips = gameState.hands[playerIndex].getTiles()
            .reduce((sum, t) => sum + t.pipCount(), 0);

        // Other players: expected pips from probability distributions
        const estimatePips = (player) => {
            let expected = 0;
            for (const tile of src.allTiles) {
                const prob = src.getProbability(player, tile);
                expected += tile.pipCount() * prob;
            }
            return expected;
        };

        const partnerPips = estimatePips(partnerIndex);
        const opp1Pips = estimatePips(opponents[0]);
        const opp2Pips = estimatePips(opponents[1]);

        const myTeamPips = myPips + partnerPips;
        const oppTeamPips = opp1Pips + opp2Pips;

        return {
            myTeamPips,
            oppTeamPips,
            pipAdvantage: oppTeamPips - myTeamPips // positive = we have fewer pips (good to block)
        };
    }

    /**
     * Estimate how many tiles of a given suit a player holds.
     * Uses probability distributions from the active view.
     * @param {number} player - Player index (0-3)
     * @param {number} suitValue - The suit value (0-6)
     * @param {Set<string>} [excludeKeys] - Tile keys to exclude (e.g., current player's hand)
     * @param {PlayerView|HandTracker} [view] - Probability source
     * @returns {number} Expected count of tiles with this suit
     * @private
     */
    _estimateSuitCount(player, suitValue, excludeKeys, view) {
        const src = view || this.handTracker;
        if (!src) return 0;
        let expected = 0;
        for (const tile of src.allTiles) {
            if (!tile.hasValue(suitValue)) continue;
            if (excludeKeys && excludeKeys.has(tile.toKey())) continue;
            const prob = src.getProbability(player, tile);
            expected += prob;
        }
        return expected;
    }

    /**
     * Find a high-confidence blocking opportunity (cuadrar)
     * Only blocks when pip count favors our team, unless defensive necessity.
     * @param {Array} validMoves
     * @param {GameState} gameState
     * @param {number} playerIndex
     * @param {Chain} chain
     * @param {PlayerView|HandTracker} [view] - Probability source
     * @private
     */
    _findHighConfidenceBlock(validMoves, gameState, playerIndex, chain, view) {
        const src = view || this.handTracker;
        if (!src) return null;

        const opponents = this.getOpponents(playerIndex);
        const BLOCK_THRESHOLD = 0.7; // 70% confidence required

        let bestBlockMove = null;
        let bestBlockProb = 0;

        for (const move of validMoves) {
            // Determine what ends would be after this play
            const { newLeftEnd, newRightEnd } = this._getEndsAfterPlay(move, chain);

            // Check blocking probability against each opponent
            for (const opp of opponents) {
                const blockProb = src.getBlockingProbability(opp, newLeftEnd, newRightEnd);

                if (blockProb >= BLOCK_THRESHOLD && blockProb > bestBlockProb) {
                    bestBlockProb = blockProb;
                    bestBlockMove = {
                        ...move,
                        blockProb: blockProb,
                        reasoning: ''
                    };
                }
            }
        }

        if (!bestBlockMove) return null;

        // Pip check: only block if it benefits our team
        const { myTeamPips, oppTeamPips, pipAdvantage } = this._estimateTeamPips(gameState, playerIndex, src);
        const minOppTiles = Math.min(
            gameState.hands[opponents[0]].size(),
            gameState.hands[opponents[1]].size()
        );

        if (DEBUG_AI) {
            console.log(`%c  Block pip check: Our team ~${Math.round(myTeamPips)} vs Opponents ~${Math.round(oppTeamPips)} (advantage: ${pipAdvantage > 0 ? '+' : ''}${Math.round(pipAdvantage)})`,
                'color: #ffa500');
        }

        if (pipAdvantage > this.cuadrarPipThreshold[playerIndex]) {
            // We have fewer pips - blocking is profitable
            bestBlockMove.blockType = 'offensive';
            bestBlockMove.pipAdvantage = pipAdvantage;
            Object.assign(bestBlockMove, because('reason.block', Math.round(bestBlockMove.blockProb * 100), Math.round(pipAdvantage)));
            return bestBlockMove;
        } else if (minOppTiles <= this.defensiveCloseThreshold[playerIndex]) {
            // Opponent about to win - block defensively even with pip disadvantage
            bestBlockMove.blockType = 'defensive';
            bestBlockMove.pipAdvantage = pipAdvantage;
            Object.assign(bestBlockMove, because('reason.blockDefensive', Math.round(bestBlockMove.blockProb * 100), Math.round(-pipAdvantage)));
            return bestBlockMove;
        } else {
            // We have more pips - blocking would give opponents points
            if (DEBUG_AI) {
                console.log(`%c  Block REJECTED: pip disadvantage ~${Math.round(-pipAdvantage)} pts`,
                    'color: #ff6b6b');
            }
            return null;
        }
    }

    /**
     * Find a move that supports partner's signaled suit
     * @private
     */
    _findPartnerSupportMove(validMoves, gameState, playerIndex, chain, view) {
        const partnerIndex = GameState.getPartner(playerIndex);
        const partnerSuit = this.signaledSuits[partnerIndex];

        // No partner signal yet, or partner has killed their suit
        if (partnerSuit === null || this.killedOwnSuit[partnerIndex]) {
            return null;
        }

        // Find moves that leave partner's suit open
        const partnerSupportMoves = [];

        for (const move of validMoves) {
            const { newLeftEnd, newRightEnd } = this._getEndsAfterPlay(move, chain);

            // Check if this move leaves partner's suit as one of the open ends
            if (newLeftEnd === partnerSuit || newRightEnd === partnerSuit) {
                partnerSupportMoves.push(move);
            }
        }

        if (partnerSupportMoves.length === 0) {
            return null;
        }

        // If multiple moves support partner, pick the one with best weighted score
        if (partnerSupportMoves.length === 1) {
            return {
                ...partnerSupportMoves[0],
                ...because('reason.partnerSalida', partnerSuit)
            };
        }

        // Score the support moves and pick best
        const scoredMoves = partnerSupportMoves.map(move => ({
            ...move,
            score: this.scoreMove(move, gameState, playerIndex, view)
        }));
        scoredMoves.sort((a, b) => b.score.total - a.score.total);

        return {
            ...scoredMoves[0],
            ...because('reason.partnerSalida', partnerSuit)
        };
    }

    /**
     * Get the open ends after a hypothetical play
     * @private
     */
    _getEndsAfterPlay(move, chain) {
        if (chain.isEmpty()) {
            // First play - both ends are the tile values
            return {
                newLeftEnd: move.tile.low,
                newRightEnd: move.tile.high
            };
        }

        const currentLeftEnd = chain.leftEnd;
        const currentRightEnd = chain.rightEnd;

        if (move.end === 'left') {
            // Playing on left end
            const connectValue = currentLeftEnd;
            const newLeftEnd = move.tile.getOtherValue(connectValue);
            return {
                newLeftEnd: newLeftEnd === -1 ? connectValue : newLeftEnd,
                newRightEnd: currentRightEnd
            };
        } else {
            // Playing on right end
            const connectValue = currentRightEnd;
            const newRightEnd = move.tile.getOtherValue(connectValue);
            return {
                newLeftEnd: currentLeftEnd,
                newRightEnd: newRightEnd === -1 ? connectValue : newRightEnd
            };
        }
    }

    /**
     * Get AI recommendation for a player's move (used by Genín advice and the
     * post-move debrief evaluation).
     *
     * As of v1.2.2 this delegates to chooseMove() so Genín benefits from the
     * full master pipeline — priorities (P1 winning, P2 cuadrar, P3 partner
     * support), the 10-factor scoring with calibrated probabilities, firme
     * strategy, cuadrar pip-advantage threshold, and ISMCTS tree search at
     * master difficulty. Previously this returned the highest static-scored
     * move only, which Mario observed as "very focused on single plays
     * rather than the longitudinal game" — accurate, because no lookahead or
     * priorities ran.
     *
     * Player 0 (the human) defaults to master in the SmartAI constructor and
     * main.js does not override it, so this call uses the master decision
     * path (ISMCTS in the fallback). The static scoreMove() result on the
     * chosen move is still computed for the explainer's factor breakdown.
     * The search runs with Genín's reward (COACH_REWARD_SHAPING).
     *
     * @param {GameState} gameState - The current game state
     * @param {number} playerIndex - Which player to evaluate for
     * @returns {{tile: Tile, end: string, reasoning: string, score: number}|null}
     */
    getRecommendation(gameState, playerIndex) {
        const move = this._asCoach(playerIndex, () => this.chooseMove(gameState, playerIndex));
        if (move === null) return null; // Must pass
        const score = this.scoreMove(move, gameState, playerIndex);
        return {
            tile: move.tile,
            end: move.end,
            reasoning: move.reasoning || tr('reason.best'),
            reasoningI18n: move.reasoningI18n ?? (move.reasoning ? null : phrase('reason.best')),
            score: score.total,
            // The underlying chosen move (with .score / .reasoning / .ismctsStats),
            // so the UI can hand the advice it showed to analyzeHumanTurn.
            move,
        };
    }

    /**
     * chooseMove with the larger grading budget (GRADING_ITERATIONS) and
     * Genín's reward. Only the ISMCTS (Master) path reads ismctsIterations;
     * other levels are unaffected.
     * @private
     */
    _chooseMoveForGrading(gameState, playerIndex) {
        const saved = this.ismctsIterations;
        this.ismctsIterations = Math.max(saved, GRADING_ITERATIONS);
        try {
            return this._asCoach(playerIndex, () => this.chooseMove(gameState, playerIndex));
        } finally {
            this.ismctsIterations = saved;
        }
    }

    /**
     * Run fn with the seat's ISMCTS reward set to Genín's (COACH_REWARD_SHAPING).
     * @private
     */
    _asCoach(playerIndex, fn) {
        const saved = this.ismctsRewardShaping[playerIndex];
        this.ismctsRewardShaping[playerIndex] = COACH_REWARD_SHAPING;
        try {
            return fn();
        } finally {
            this.ismctsRewardShaping[playerIndex] = saved;
        }
    }

    /**
     * Analyze a human player's turn for mano-level (per-hand) coaching feedback.
     * Captured at play time so the hand-end feedback generator can both grade the
     * play accurately (via the played move's static score) and reason about the
     * cerrar decision. The cerrar pip math uses the live engine state — the coach
     * sees all four hands, so this is ground truth, not the player's limited view.
     *
     * @param {GameState} gameState - state BEFORE the move is applied
     * @param {number} playerIndex - the human seat (typically 0)
     * @param {{tile: Tile, end: string}|null} playedMove - move about to be played, or null for a pass
     * @param {object|null} [adviceMove] - the move Genín showed the player this turn (from
     *   getRecommendation().move), if any. It becomes the reference "Genín's pick" so that
     *   following the advice you were shown is never graded against a different tile.
     * @returns {{
     *   recommendation: {tile,end,reasoning,score}|null,
     *   playedScore: number|null,
     *   cerrarAvailable: boolean,
     *   cerrarTaken: boolean,
     *   closeOutcome: {myRemaining:number, oppRemaining:number, scoreIfClosed:number}|null,
     *   recReason: string|null, recFactor: string|null,
     *   recWinRate: number|null, playedWinRate: number|null,
     *   recVisits: number, playedVisits: number,
     *   forced: boolean, legalMoves: number,
     *   handBefore: Array<[number, number]>, signals: {own: number|null, partner: number|null, opps: number[]}
     * }}
     */
    analyzeHumanTurn(gameState, playerIndex, playedMove, adviceMove = null) {
        const hand = gameState.hands[playerIndex];
        const chain = gameState.chain;
        const view = this.playerViews?.[playerIndex] || this.handTracker;
        const mustPlayDoubleSix = gameState.isFirstHand && chain.isEmpty();
        const validMoves = Rules.getValidMoves(hand, chain, mustPlayDoubleSix);

        // Grading search via chooseMove (full master pipeline) — called directly
        // rather than getRecommendation so we capture the ISMCTS root stats
        // (per-move win estimates at Master), with a larger budget for steadier grades.
        const gradingMove = this._chooseMoveForGrading(gameState, playerIndex);
        // Reference "Genín's pick": the advice the player was shown this turn if it
        // is still a legal move here; otherwise the grading search's own choice.
        const adviceOk = adviceMove && adviceMove.tile
            && validMoves.some(m => m.tile.equals(adviceMove.tile) && m.end === adviceMove.end);
        const recMove = adviceOk ? adviceMove : gradingMove;
        let recommendation = null;
        // Win rates always come from the grading search (it covers every legal move).
        const ismctsStats = gradingMove?.ismctsStats || null;
        let recScoreObj = null;
        if (recMove) {
            recScoreObj = recMove.score || this.scoreMove(recMove, gameState, playerIndex, view);
            recommendation = {
                tile: recMove.tile,
                end: recMove.end,
                reasoning: recMove.reasoning || tr('reason.best'),
                reasoningI18n: recMove.reasoningI18n ?? (recMove.reasoning ? null : phrase('reason.best')),
                score: recScoreObj.total,
            };
        }

        // Static score of the move the human actually played — lets MatchHistory
        // grade a different-tile play by true score gap instead of the old heuristic.
        const playedScoreObj = (playedMove && playedMove.tile)
            ? this.scoreMove(playedMove, gameState, playerIndex, view)
            : null;
        const playedScore = playedScoreObj ? playedScoreObj.total : null;

        // --- Score-gap coaching: the strategic reason the recommended tile is
        // stronger, plus the ISMCTS win-rate comparison (the "why" and the "how").
        // Only meaningful when the human played a DIFFERENT move than recommended. ---
        let recReason = null, recFactor = null, recWinRate = null, playedWinRate = null;
        let recVisits = 0, playedVisits = 0;
        const playedDiffers = recommendation && playedMove && playedMove.tile
            && !(playedMove.tile.equals(recommendation.tile) && playedMove.end === recommendation.end);
        if (playedDiffers) {
            // Strategic "why": the single dimension on which the recommended move
            // most out-scores the one played — an inherently positive differentiator
            // (unlike explain(), which lists a move's own pros AND "Warning:" cons
            // and so reads as self-contradictory when framed as "why it was better").
            // recFactor is the language-independent key (debrief patterns group
            // by it and resolve the phrase at render time); recReason is that
            // phrase resolved now, for the hand-end card.
            recFactor = (recScoreObj && playedScoreObj)
                ? this.explainer.contrastFactor(recScoreObj.factors, playedScoreObj.factors)
                : null;
            recReason = recFactor ? this.explainer.explainContrast(recScoreObj.factors, playedScoreObj.factors) : null;
            // ISMCTS "how": per-move win estimates from simulating sampled deals.
            // Keys match the rootStats format `${tile.toKey()}|${end}`.
            if (ismctsStats && ismctsStats.length) {
                const recKey = `${recommendation.tile.toKey()}|${recommendation.end}`;
                const playedKey = `${playedMove.tile.toKey()}|${playedMove.end}`;
                const recEntry = ismctsStats.find(e => e.move === recKey);
                const playedEntry = ismctsStats.find(e => e.move === playedKey);
                if (recEntry && recEntry.visits > 0) recWinRate = recEntry.winRate;
                if (playedEntry && playedEntry.visits > 0) playedWinRate = playedEntry.winRate;
                // Visits tell how well the search explored each move — grading
                // falls back to the static score when the played move got few.
                recVisits = recEntry?.visits || 0;
                playedVisits = playedEntry?.visits || 0;
            }
        }

        // Cerrar availability / decision.
        const cerrarMoves = validMoves.filter(m => this._willCerrar(m, chain));
        const cerrarAvailable = cerrarMoves.length > 0;
        const cerrarTaken = !!(playedMove && playedMove.tile && this._willCerrar(playedMove, chain));

        // Ground-truth counterfactual: what would closing have scored right now?
        // Cerrar rule: the team with fewer remaining pips wins the loser's pip total;
        // a tie goes to the closing team. Positive scoreIfClosed = points FOR the
        // human's team; negative = points conceded to the opponents.
        let closeOutcome = null;
        if (cerrarAvailable) {
            const partner = GameState.getPartner(playerIndex);
            const opps = this.getOpponents(playerIndex);
            const closingMove = cerrarTaken ? playedMove : cerrarMoves[0];
            const closeValue = this._getEndsAfterPlay(closingMove, chain).newLeftEnd;

            // --- Ground truth (the OUTCOME: coach sees all four hands) ---
            const myTeamPips = hand.pipCount() + gameState.hands[partner].pipCount();
            const oppRemaining = gameState.hands[opps[0]].pipCount() + gameState.hands[opps[1]].pipCount();
            const myRemaining = myTeamPips - closingMove.tile.pipCount();
            const scoreIfClosed = myRemaining <= oppRemaining ? oppRemaining : -myRemaining;

            // --- Information set (the PROCESS: what the player could infer) ---
            // Estimate the pip edge from the human's own PlayerView, which weighs
            // opponents' likely holdings using the passes/fallas actually observed.
            // Positive inferredEdge = you were likely ahead → closing indicated.
            const est = this._estimateTeamPips(gameState, playerIndex, view);
            const inferredEdge = est ? est.pipAdvantage : 0;
            // The concrete, readable tells: each opponent's inferred fallas (values
            // they revealed they can't hold by passing) and their tiles remaining.
            const ds = view?.deadSuits;
            const oppFallas = opps.map(o =>
                ds && ds[o] ? [...ds[o]].sort((a, b) => a - b) : []
            );
            const oppTiles = opps.map(o => gameState.hands[o].size());

            closeOutcome = {
                closeValue,
                // outcome (ground truth) — in multiplayer the other hands are hidden
                // until the hand ends, so RemoteGame recomputes these three from the
                // revealed hands (closeTilePips is what closing takes off our total)
                myRemaining, oppRemaining, scoreIfClosed,
                closeTilePips: closingMove.tile.pipCount(),
                // process (information set available to the player)
                inferredEdge, oppFallas, oppTiles,
            };
        }

        return {
            recommendation, playedScore, cerrarAvailable, cerrarTaken, closeOutcome,
            recReason, recFactor, recWinRate, playedWinRate, recVisits, playedVisits,
            // Debrief context: a forced move (one legal option) is not a decision
            // and is excluded from accuracy; handBefore + signals + the ends in the
            // play's stateSnapshot let the debrief redraw the moment.
            forced: validMoves.length === 1,
            legalMoves: validMoves.length,
            handBefore: hand.getTiles().map(tl => [tl.high, tl.low]),
            signals: {
                own: this.signaledSuits?.[playerIndex] ?? null,
                partner: this.signaledSuits?.[GameState.getPartner(playerIndex)] ?? null,
                // Opponents' live signaled suits (a suit they later killed no longer counts),
                // matching StrategicExplainer's opponent-suit warning.
                opps: [...new Set(this.getOpponents(playerIndex)
                    .filter(o => this.signaledSuits?.[o] != null && !this.killedOwnSuit?.[o])
                    .map(o => this.signaledSuits[o]))],
            },
        };
    }

    /**
     * Score a potential move based on strategic principles.
     * @param {object} move
     * @param {GameState} gameState
     * @param {number} playerIndex
     * @param {PlayerView|HandTracker} [view] - Probability source
     * @returns {{total: number, factors: object}}
     */
    scoreMove(move, gameState, playerIndex, view) {
        const { tile, end } = move;
        const hand = gameState.hands[playerIndex];
        const chain = gameState.chain;
        const partnerIndex = GameState.getPartner(playerIndex);

        const factors = {
            suitDominance: 0,
            doubleManagement: 0,
            partnerSupport: 0,
            ownSuitProtection: 0,
            firmeProtection: 0,
            oppSuitAvoidance: 0,
            blockingPotential: 0,
            pipManagement: 0,
            handFlexibility: 0,
            paceControl: 0
        };

        // Determine what end value we're leaving open after this play
        const currentEndValue = chain.isEmpty() ? null : (end === 'left' ? chain.leftEnd : chain.rightEnd);
        const newEndValue = chain.isEmpty() ? tile.high : tile.getOtherValue(currentEndValue);
        const opponents = this.getOpponents(playerIndex);

        // Team dynamics: who's leading (fewer tiles)?
        const myTiles = hand.size();
        const partnerTiles = gameState.hands[partnerIndex].size();
        const partnerLeading = partnerTiles < myTiles;
        const iAmLeading = myTiles < partnerTiles;

        // 1. SUIT DOMINANCE - team control of the suit left open
        // Uses HandTracker to estimate who holds the remaining tiles.
        // Range: -50 (opponents control suit) to +50 (we control suit)
        if (newEndValue !== null && newEndValue !== -1) {
            const myCount = this.countSuitInHand(hand, newEndValue);
            // myCount / partnerCount / oppCount are all in *tile* units, so the
            // denominator uses the tile-accurate helper too. Fixes an
            // off-by-one inherited from the legacy getRemainingInSuit() once
            // the suit's double has been played.
            const remaining = this.getRemainingTilesInSuit(newEndValue);
            if (remaining > 0) {
                const src = view || this.handTracker;
                if (src) {
                    // Exclude own tiles from estimates to prevent double-counting
                    // (myCount is exact; HandTracker doesn't know which computer player has what)
                    const myTileKeys = new Set(hand.getTiles().map(t => t.toKey()));
                    const partnerCount = this._estimateSuitCount(partnerIndex, newEndValue, myTileKeys, src);
                    const oppCount = this._estimateSuitCount(opponents[0], newEndValue, myTileKeys, src)
                                   + this._estimateSuitCount(opponents[1], newEndValue, myTileKeys, src);
                    const myTeamCount = myCount + partnerCount;
                    factors.suitDominance = ((myTeamCount - oppCount) / remaining) * 50;
                } else {
                    // Fallback without HandTracker: personal count only
                    factors.suitDominance = (myCount / remaining) * 50;
                }
            }
        }

        // 2. DOUBLE MANAGEMENT - prioritize playing doubles when you have cover
        if (tile.isDouble()) {
            const hasCover = this.hasCoverForDouble(hand, tile, chain);
            if (hasCover) {
                factors.doubleManagement = 25;
            } else {
                if (this.isSuitNearlyDead(tile.high)) {
                    factors.doubleManagement = 10; // Less risky, suit is drying up
                } else {
                    factors.doubleManagement = -15; // Risky
                }
            }
        }

        // 3. PARTNER SUPPORT - keep partner's signaled suit open on the board
        // Modulated by who's leading: amplify when partner leads, reduce when I lead
        const partnerSuit = this.signaledSuits[partnerIndex];
        if (partnerSuit !== null && !this.killedOwnSuit[partnerIndex] && !chain.isEmpty()) {
            const { newLeftEnd: pNewLeft, newRightEnd: pNewRight } = this._getEndsAfterPlay(move, chain);
            const partnerSuitStillOpen = (pNewLeft === partnerSuit || pNewRight === partnerSuit);
            const partnerSuitWasOpen = (chain.leftEnd === partnerSuit || chain.rightEnd === partnerSuit);

            if (partnerSuitStillOpen) {
                factors.partnerSupport = 20; // Good: partner's suit remains open
            } else if (partnerSuitWasOpen) {
                factors.partnerSupport = -25; // Bad: we killed partner's suit
            }

            // Adjust based on who's leading on the team
            if (partnerLeading) {
                // Partner is leading (fewer tiles) - amplify support
                factors.partnerSupport = Math.round(factors.partnerSupport * 1.5);
            } else if (iAmLeading) {
                // I'm leading - reduce support, focus on finishing
                factors.partnerSupport = Math.round(factors.partnerSupport * 0.5);
            }
        }

        // 4. OWN SUIT PROTECTION - protect your own salida/signaled suit
        // Also modulated: protect more when I'm leading, less when partner leads
        const ownSuit = this.signaledSuits[playerIndex];
        if (ownSuit !== null && !this.killedOwnSuit[playerIndex] && !chain.isEmpty()) {
            const { newLeftEnd, newRightEnd } = this._getEndsAfterPlay(move, chain);
            const ownSuitStillOpen = (newLeftEnd === ownSuit || newRightEnd === ownSuit);
            const ownSuitWasOpen = (chain.leftEnd === ownSuit || chain.rightEnd === ownSuit);

            if (ownSuitStillOpen) {
                factors.ownSuitProtection = 20;
            } else if (ownSuitWasOpen) {
                factors.ownSuitProtection = -25;
            }

            // When partner is leading, own suit matters less
            if (partnerLeading) {
                factors.ownSuitProtection = Math.round(factors.ownSuitProtection * 0.5);
            }
        }

        // 5. FIRME PROTECTION - preserve guaranteed plays on locked ends
        // A "firme" exists when you hold ALL remaining tiles of a suit on an open end.
        //   preserveScore  — accumulates spend/preserve logic and the A latent-firme
        //                    bonus. Subject to the partner-leading damper (C).
        //   oppPenalty     — accumulates the B1 opp-firme trigger penalty. NOT damped:
        //                    handing an opponent firme is bad regardless of partner state.
        if (!chain.isEmpty()) {
            const leftEnd = chain.leftEnd;
            const rightEnd = chain.rightEnd;

            // Check each open end for firme. Uses getRemainingTilesInSuit so
            // detection stays correct after the suit's double has been played
            // (the legacy face-based getRemainingInSuit was off by one there).
            const checkFirme = (endValue) => {
                const myCount = this.countSuitInHand(hand, endValue);
                const remaining = this.getRemainingTilesInSuit(endValue);
                return myCount > 0 && myCount === remaining;
            };

            const leftFirme = checkFirme(leftEnd);
            const rightFirme = checkFirme(rightEnd);

            let preserveScore = 0;
            let oppPenalty = 0;

            if (leftFirme || rightFirme) {
                // We have a firme! Check if this move spends a firme tile
                const playingOnFirmeEnd =
                    (end === 'left' && leftFirme) || (end === 'right' && rightFirme);

                if (playingOnFirmeEnd) {
                    // Spending a firme tile - how many do we have left?
                    const firmeEnd = (end === 'left') ? leftEnd : rightEnd;
                    const firmeCount = this.countSuitInHand(hand, firmeEnd);
                    preserveScore = (firmeCount <= 1) ? -35 : -10;
                } else {
                    // Playing on the other end, preserving firme - bonus
                    // Bigger bonus for stronger firme (more tiles = more guaranteed plays)
                    const firmeEnd = leftFirme ? leftEnd : rightEnd;
                    const firmeCount = this.countSuitInHand(hand, firmeEnd);
                    preserveScore = 10 + (firmeCount * 5); // 15-40 range
                }
            }

            // 5a. Move-effect firme reasoning (A + B1 + C).
            if (newEndValue !== null && newEndValue !== -1) {

                // --- A: latent-firme creation ---
                // After this play, my V-count and the unplayed-V pool both
                // drop by 1, so "firme on newEndValue post-play" reduces to
                // "firme on newEndValue right now" — no recomputation needed.
                const myCountNew = this.countSuitInHand(hand, newEndValue);
                const remainNew = this.getRemainingTilesInSuit(newEndValue);
                const newEndAlreadyOnBoard =
                    (newEndValue === leftEnd || newEndValue === rightEnd);
                if (!newEndAlreadyOnBoard
                        && myCountNew > 0 && myCountNew === remainNew) {
                    preserveScore += 12 + (myCountNew * 4);
                }

                // --- B1: direct opp-firme trigger ---
                // Only fires when I'm playing my last tile of some suit V.
                const src = view || this.handTracker;
                if (src) {
                    const myKeys = new Set(hand.getTiles().map(t => t.toKey()));
                    const valuesOnTile = tile.isDouble()
                        ? [tile.high] : [tile.high, tile.low];
                    for (const v of valuesOnTile) {
                        if (this.countSuitInHand(hand, v) !== 1) continue; // not my last
                        // Other unplayed V-tiles (not mine, not already played)
                        const otherV = [];
                        for (const T of this.handTracker.allTiles) {
                            if (!T.hasValue(v)) continue;
                            const loc = this.handTracker.knownLocations.get(T.toKey());
                            if (loc === 'played') continue;
                            if (myKeys.has(T.toKey())) continue;
                            otherV.push(T);
                        }
                        if (otherV.length === 0) continue;
                        for (const opp of opponents) {
                            let p = 1;
                            for (const T of otherV) {
                                p *= src.getProbability(opp, T);
                                if (p < 0.01) break;
                            }
                            if (p > 0.3) {
                                oppPenalty -= Math.round(p * otherV.length * 6);
                            }
                        }
                    }
                }

                // --- C: partner-leading override ---
                // When partner is the overall leader (fewest tiles among all four),
                // damp preserveScore toward 0 by P(partner passes on newEndValue).
                // If partner can play newEndValue easily, preserve is fine; if
                // partner is blocked there, hoarding firme jams the team and the
                // preserve bonus / spend penalty both melt away. oppPenalty is
                // unaffected — handing opp firme is always bad.
                const partnerTiles = gameState.hands[partnerIndex].size();
                const myTiles = hand.size();
                const oppATiles = gameState.hands[opponents[0]].size();
                const oppBTiles = gameState.hands[opponents[1]].size();
                const partnerLeading = partnerTiles < myTiles
                                       && partnerTiles <= oppATiles
                                       && partnerTiles <= oppBTiles;
                if (partnerLeading && preserveScore !== 0 && src) {
                    const pPartnerPass = src.getPassProbability(partnerIndex, newEndValue);
                    preserveScore = Math.round(preserveScore * (1 - pPartnerPass));
                }
            }

            factors.firmeProtection = preserveScore + oppPenalty;
        }

        // 5b. OPPONENT SUIT AVOIDANCE - penalize leaving ends in opponents' strong suits
        if (!chain.isEmpty()) {
            const { newLeftEnd: avLeft, newRightEnd: avRight } = this._getEndsAfterPlay(move, chain);
            let oppSuitPenalty = 0;
            for (const opp of opponents) {
                const oppSuit = this.signaledSuits[opp];
                if (oppSuit === null || this.killedOwnSuit[opp]) continue;
                if (avLeft === oppSuit || avRight === oppSuit) {
                    oppSuitPenalty -= 20;
                }
            }
            factors.oppSuitAvoidance = oppSuitPenalty;
        }

        // 6. BLOCKING - exploit inferred weaknesses (passes + soft avoidance evidence)
        let blockingScore = 0;
        for (const opp of opponents) {
            const passedSuits = gameState.passHistory[opp];

            if (newEndValue !== null && newEndValue !== -1) {
                if (passedSuits.has(newEndValue)) {
                    // Hard evidence: opponent passed on this suit — strong block signal
                    blockingScore += 20;
                } else {
                    // Soft evidence: graduated by how many times opponent avoided this suit
                    const skipCount = this.suitSkipCount[opp][newEndValue];
                    if (skipCount > 0) {
                        blockingScore += Math.min(10, skipCount * 5);
                    }
                }
            }
        }
        factors.blockingPotential = blockingScore;

        // 7. PIP MANAGEMENT - prefer playing high-pip tiles early
        const tilesPlayed = chain.size();
        if (this.pipAwareClose[playerIndex]) {
            // Pip-aware variant: keep dumping heavies attractive through the
            // mid-game, and ramp it up sharply in the late game (≥16 tiles down,
            // ~3 tiles left per hand) when a close or block is likely and the
            // hand will be decided on remaining pips. This lets pipManagement
            // compete with suitDominance instead of being swamped by it.
            let mult;
            if (tilesPlayed < 10) mult = 1.5;
            else if (tilesPlayed < 16) mult = 1.5;
            else mult = 3.0;
            factors.pipManagement = tile.pipCount() * mult;
        } else if (tilesPlayed < 10) {
            factors.pipManagement = tile.pipCount() * 1.5;
        } else {
            factors.pipManagement = tile.pipCount() * 0.5;
        }

        // 8. HAND FLEXIBILITY - prefer moves that keep diverse playable values
        // More distinct values = harder to block
        const playableValues = new Set();
        for (const t of hand.getTiles()) {
            if (!t.equals(tile)) {
                playableValues.add(t.high);
                playableValues.add(t.low);
            }
        }
        factors.handFlexibility = playableValues.size * 3; // 0-21 range

        // 9. PACE CONTROL - adjust strategy based on who's closest to winning
        const minOppTiles = Math.min(
            gameState.hands[opponents[0]].size(),
            gameState.hands[opponents[1]].size()
        );

        if (minOppTiles <= 2) {
            // Opponent close to winning - defensive: leave values they lack
            const { newLeftEnd, newRightEnd } = this._getEndsAfterPlay(move, chain);
            let defenseScore = 0;
            for (const opp of opponents) {
                if (gameState.hands[opp].size() <= 2) {
                    if (this.playerLacksSuit(opp, newLeftEnd)) defenseScore += 10;
                    if (this.playerLacksSuit(opp, newRightEnd)) defenseScore += 10;
                }
            }
            factors.paceControl = defenseScore;
        } else if (partnerTiles <= 2) {
            // Partner close to winning - open the game for them
            if (!chain.isEmpty()) {
                const { newLeftEnd, newRightEnd } = this._getEndsAfterPlay(move, chain);
                const pSuit = this.signaledSuits[partnerIndex];
                // Bonus for leaving partner's suit open
                if (pSuit !== null && (newLeftEnd === pSuit || newRightEnd === pSuit)) {
                    factors.paceControl = 15;
                }
                // Also bonus if we're NOT blocking both ends for partner
                if (!this.playerLacksSuit(partnerIndex, newLeftEnd) ||
                    !this.playerLacksSuit(partnerIndex, newRightEnd)) {
                    factors.paceControl += 5;
                }
            }
        }

        // Calculate total score
        const total = Object.values(factors).reduce((sum, val) => sum + val, 0);

        return { total, factors };
    }

    /**
     * Generate a human-readable explanation for why this move was chosen.
     */
    explainMove(score) {
        const dominated = [];

        if (score.factors.suitDominance >= 25) dominated.push('suit dominance');
        if (score.factors.doubleManagement >= 20) dominated.push('unload double with cover');
        if (score.factors.doubleManagement < 0) dominated.push('risky double');
        if (score.factors.partnerSupport >= 15) dominated.push('support partner');
        if (score.factors.ownSuitProtection >= 15) dominated.push('protect own suit');
        if (score.factors.ownSuitProtection < -15) dominated.push('kills own suit');
        if (score.factors.firmeProtection >= 15) dominated.push('preserve firme');
        if (score.factors.firmeProtection < -15) dominated.push('spends firme');
        if (score.factors.oppSuitAvoidance <= -20) dominated.push('plays opponent suit');
        if (score.factors.blockingPotential >= 20) dominated.push('block opponent');
        if (score.factors.pipManagement >= 10) dominated.push('high pip tile');
        if (score.factors.handFlexibility >= 18) dominated.push('keeps flexibility');
        if (score.factors.paceControl >= 10) dominated.push('pace control');
        if (score.factors.paceControl < 0) dominated.push('defensive');

        if (dominated.length === 0) {
            return 'Best available option';
        }
        return dominated.join(', ');
    }

    /**
     * Count how many tiles in hand contain a given value.
     */
    countSuitInHand(hand, value) {
        return hand.getTiles().filter(t => t.hasValue(value)).length;
    }

    /**
     * Check if we have cover for playing a double.
     */
    hasCoverForDouble(hand, doubleTile, chain) {
        const value = doubleTile.high;
        const tilesWithValue = hand.getTiles().filter(t =>
            t.hasValue(value) && !t.equals(doubleTile)
        );
        return tilesWithValue.length > 0;
    }

    /**
     * Get opponent player indices.
     */
    getOpponents(playerIndex) {
        const team = GameState.getTeam(playerIndex);
        return team === 0 ? [1, 3] : [0, 2];
    }

    /**
     * Get the name of this AI for display purposes.
     */
    getName() {
        return 'Smart AI';
    }
}
