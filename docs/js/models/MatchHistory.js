import { GameState } from './GameState.js';

// Grading at Master by the simulated win-rate drop (Genín's pick minus your play,
// from the ISMCTS grading search). Bands chosen from measured stability (CHANGELOG 1.9.0).
export const WR_GOOD_PTS = 5;          // drop ≤ 5 points: good
export const WR_QUESTIONABLE_PTS = 15; // ≤ 15 points: questionable; more: mistake
export const WR_MIN_VISITS = 30;       // fewer visits to your move → too noisy, use the static score

/**
 * The simulated win-rate drop in whole points, computed exactly as the
 * explanations display it ("~60% vs ~55%" → 5), so a grade never disagrees with
 * the numbers the player sees. Null when either win rate is missing.
 */
export function winRateDropPts(turnAnalysis) {
    const ta = turnAnalysis;
    if (!ta || ta.recWinRate == null || ta.playedWinRate == null) return null;
    return Math.round(ta.recWinRate * 100) - Math.round(ta.playedWinRate * 100);
}

/**
 * MatchHistory - Tracks all plays across the entire match for debrief analysis.
 *
 * Data Structure:
 * {
 *   hands: [{
 *     handNumber: number,
 *     startingPlayer: number,
 *     startingHands: string[][] | null,  // tile keys ('6-4') dealt to each seat
 *     plays: [{
 *       player: number,
 *       tile: Tile | null,
 *       end: string | null,
 *       timestamp: number,
 *       stateSnapshot: { chain, leftEnd, rightEnd, handSizes, matchScores },
 *       aiRecommendation: { tile, end, reasoning, reasoningI18n, score } | null,
 *       actualReasoning: string | null,       // the AI's note, in the language of the moment
 *       actualReasoningI18n: { i18n, args } | null,   // the same as a phrase (i18n/phrase.js)
 *       isHuman: boolean,
 *       evaluation: 'optimal' | 'good' | 'questionable' | 'mistake' | null
 *     }],
 *     quizResults: [{
 *       playIndex: number,
 *       targetPlayer: number,
 *       userPrediction: string[],
 *       actualHand: string[],
 *       score: number,
 *       correct: number,
 *       wrong: number,
 *       missed: number,
 *       timestamp: number
 *     }],
 *     result: { reason, winner, points, finalHands }
 *   }]
 * }
 */
export class MatchHistory {
    constructor() {
        this.hands = [];
        this.currentHand = null;
    }

    /**
     * Start tracking a new hand
     * @param {number} handNumber
     * @param {number} startingPlayer
     * @param {string[][]} [startingHands] - tile keys dealt to each seat (the game
     *   log); null where they aren't known (multiplayer: only your own hand)
     */
    startHand(handNumber, startingPlayer, startingHands = null) {
        this.currentHand = {
            handNumber: handNumber,
            startingPlayer: startingPlayer,
            startingHands: startingHands,
            plays: [],
            quizResults: [],
            result: null
        };
        this.hands.push(this.currentHand);
    }

    /**
     * Record a play in the current hand
     * @param {object} playRecord
     */
    recordPlay(playRecord) {
        if (!this.currentHand) {
            console.warn('MatchHistory: No current hand to record play');
            return;
        }

        const record = {
            player: playRecord.player,
            tile: playRecord.tile,
            end: playRecord.end,
            timestamp: Date.now(),
            stateSnapshot: playRecord.stateSnapshot || null,
            aiRecommendation: playRecord.aiRecommendation || null,
            actualReasoning: playRecord.actualReasoning || null,
            actualReasoningI18n: playRecord.actualReasoningI18n || null,
            // Per-turn coaching instrumentation (human plays only): played-move
            // score, cerrar availability/decision, and the ground-truth cerrar
            // counterfactual. Consumed by the mano-level hand feedback generator.
            turnAnalysis: playRecord.turnAnalysis || null,
            isHuman: playRecord.isHuman || false,
            evaluation: null // Will be set by evaluateHumanPlays()
        };

        // Evaluate human plays immediately
        if (record.isHuman && record.aiRecommendation && record.tile) {
            record.evaluation = this._evaluatePlay(record);
        }

        this.currentHand.plays.push(record);
    }

    /**
     * End the current hand with results
     * @param {object} result - { reason, winner, points, finalHands }
     */
    endHand(result) {
        if (!this.currentHand) {
            console.warn('MatchHistory: No current hand to end');
            return;
        }

        this.currentHand.result = {
            reason: result.reason,
            winner: result.winner,
            points: result.points,
            finalHands: result.finalHands
        };
    }

    /**
     * Evaluate a single human play against AI recommendation
     * @param {object} record - The play record
     * @returns {string} 'optimal' | 'good' | 'questionable' | 'mistake'
     */
    _evaluatePlay(record) {
        const { tile, end, aiRecommendation } = record;

        if (!aiRecommendation || !aiRecommendation.tile) {
            return null;
        }

        const recTile = aiRecommendation.tile;
        const recEnd = aiRecommendation.end;
        const recScore = aiRecommendation.score || 0;

        // Same tile and end = optimal
        if (tile.equals(recTile) && end === recEnd) {
            return 'optimal';
        }

        // Master: grade by the simulated win-rate drop when the search explored
        // your move enough — so the grade agrees with the "~X% vs ~Y%" shown.
        // Otherwise (static levels, priority shortcuts, rarely-visited moves)
        // fall through to the static score below.
        const drop = winRateDropPts(record.turnAnalysis);
        if (drop != null && (record.turnAnalysis.playedVisits ?? 0) >= WR_MIN_VISITS) {
            if (drop <= WR_GOOD_PTS) return 'good';
            if (drop <= WR_QUESTIONABLE_PTS) return 'questionable';
            return 'mistake';
        }

        // Same tile, different end = good
        if (tile.equals(recTile)) {
            return 'good';
        }

        // Different tile - grade by the true score gap when we have the played
        // move's score (captured in turnAnalysis via SmartAI.analyzeHumanTurn).
        const playedScore = record.turnAnalysis?.playedScore
            ?? record.stateSnapshot?.playedScore;
        if (playedScore !== undefined && playedScore !== null) {
            const scoreDiff = recScore - playedScore;

            if (scoreDiff <= 10) {
                return 'good';
            } else if (scoreDiff <= 25) {
                return 'questionable';
            } else {
                return 'mistake';
            }
        }

        // Fallback heuristic (no played-move score available): if the tiles share
        // a value it's probably not catastrophic, otherwise call it a mistake.
        const sharedValue = tile.hasValue(recTile.high) || tile.hasValue(recTile.low);
        if (sharedValue) {
            return 'questionable';
        }

        return 'mistake';
    }

    /**
     * Evaluate all human plays in the match history
     * Called at the end of a match or for debrief
     */
    evaluateHumanPlays() {
        for (const hand of this.hands) {
            for (const play of hand.plays) {
                if (play.isHuman && play.tile && play.aiRecommendation && !play.evaluation) {
                    play.evaluation = this._evaluatePlay(play);
                }
            }
        }
    }

    /**
     * A forced play had exactly one legal move — not a decision, so it is left
     * out of accuracy (debrief headline, lifetime Genín agreement, Claude prompt).
     * @param {object} play - play record
     * @returns {boolean}
     */
    static isForced(play) {
        return play?.turnAnalysis?.forced === true;
    }

    /**
     * Get statistics for human plays. Forced plays are counted separately and
     * excluded from the grade buckets and total (real decisions only).
     * @returns {object} { optimal, good, questionable, mistake, total, passes, forced }
     */
    getHumanStats() {
        const stats = {
            optimal: 0,
            good: 0,
            questionable: 0,
            mistake: 0,
            total: 0,
            passes: 0,
            forced: 0
        };

        for (const hand of this.hands) {
            for (const play of hand.plays) {
                if (play.isHuman) {
                    if (play.tile === null) {
                        stats.passes++;
                    } else if (MatchHistory.isForced(play)) {
                        stats.forced++;
                    } else if (play.evaluation) {
                        stats[play.evaluation]++;
                        stats.total++;
                    }
                }
            }
        }

        return stats;
    }

    /**
     * Get key moments (mistakes and questionable plays)
     * @returns {Array} Array of { handNumber, playIndex, play }
     */
    getKeyMoments() {
        const moments = [];

        for (const hand of this.hands) {
            for (let i = 0; i < hand.plays.length; i++) {
                const play = hand.plays[i];
                if (play.isHuman && (play.evaluation === 'mistake' || play.evaluation === 'questionable')) {
                    moments.push({
                        handNumber: hand.handNumber,
                        playIndex: i,
                        play: play
                    });
                }
            }
        }

        return moments;
    }

    /**
     * Get highlight plays (human plays graded optimal/good). Used by the
     * post-match Claude analysis to balance the mistakes view with the
     * player's actual strengths. Returns at most `limit` entries to keep
     * the prompt focused.
     * @param {number} [limit=3]
     * @returns {Array} Array of { handNumber, playIndex, play }
     */
    getHighlightMoments(limit = 3) {
        const moments = [];
        for (const hand of this.hands) {
            for (let i = 0; i < hand.plays.length; i++) {
                const play = hand.plays[i];
                if (play.isHuman && !MatchHistory.isForced(play)
                    && (play.evaluation === 'optimal' || play.evaluation === 'good')) {
                    moments.push({
                        handNumber: hand.handNumber,
                        playIndex: i,
                        play: play,
                    });
                }
            }
        }
        // Optimal first, then good; preserve play order within each tier.
        moments.sort((a, b) => {
            if (a.play.evaluation === b.play.evaluation) return 0;
            return a.play.evaluation === 'optimal' ? -1 : 1;
        });
        return moments.slice(0, limit);
    }

    /**
     * Get all human plays with their evaluations
     * @returns {Array}
     */
    getHumanPlays() {
        const plays = [];

        for (const hand of this.hands) {
            for (let i = 0; i < hand.plays.length; i++) {
                const play = hand.plays[i];
                if (play.isHuman) {
                    plays.push({
                        handNumber: hand.handNumber,
                        playIndex: i,
                        play: play
                    });
                }
            }
        }

        return plays;
    }

    /**
     * Get the number of hands played
     * @returns {number}
     */
    getHandCount() {
        return this.hands.length;
    }

    /**
     * Get a specific hand's data
     * @param {number} handNumber
     * @returns {object|null}
     */
    getHand(handNumber) {
        return this.hands.find(h => h.handNumber === handNumber) || null;
    }

    /**
     * Record a quiz result for the current hand
     * @param {object} quizResult - { targetPlayer, userPrediction, actualHand, score, correct, wrong, missed }
     */
    recordQuizResult(quizResult) {
        if (!this.currentHand) {
            console.warn('MatchHistory: No current hand to record quiz');
            return;
        }

        const record = {
            playIndex: this.currentHand.plays.length,
            targetPlayer: quizResult.targetPlayer,
            userPrediction: quizResult.userPrediction,
            actualHand: quizResult.actualHand,
            score: quizResult.score,
            correct: quizResult.correct,
            wrong: quizResult.wrong,
            missed: quizResult.missed,
            timestamp: Date.now()
        };

        this.currentHand.quizResults.push(record);
    }

    /**
     * Get all quiz results for the match
     * @returns {Array}
     */
    getQuizResults() {
        const results = [];
        for (const hand of this.hands) {
            for (const quiz of (hand.quizResults || [])) {
                results.push({
                    handNumber: hand.handNumber,
                    ...quiz
                });
            }
        }
        return results;
    }

    /**
     * Get quiz statistics for the match
     * @returns {object}
     */
    getQuizStats() {
        const results = this.getQuizResults();

        if (results.length === 0) {
            return {
                totalQuizzes: 0,
                totalScore: 0,
                avgScore: 0,
                totalCorrect: 0,
                totalWrong: 0,
                totalMissed: 0,
                accuracy: 0
            };
        }

        let totalScore = 0;
        let totalCorrect = 0;
        let totalWrong = 0;
        let totalMissed = 0;

        for (const quiz of results) {
            totalScore += quiz.score || 0;
            totalCorrect += quiz.correct || 0;
            totalWrong += quiz.wrong || 0;
            totalMissed += quiz.missed || 0;
        }

        const totalPredictions = totalCorrect + totalWrong;
        const accuracy = totalPredictions > 0
            ? Math.round((totalCorrect / totalPredictions) * 100)
            : 0;

        return {
            totalQuizzes: results.length,
            totalScore: totalScore,
            avgScore: Math.round(totalScore / results.length),
            totalCorrect: totalCorrect,
            totalWrong: totalWrong,
            totalMissed: totalMissed,
            accuracy: accuracy
        };
    }

    /**
     * Reset for a new match
     */
    reset() {
        this.hands = [];
        this.currentHand = null;
    }

    /**
     * Serialize match history for API calls
     * @returns {object}
     */
    toJSON() {
        return {
            hands: this.hands.map(hand => ({
                handNumber: hand.handNumber,
                startingPlayer: hand.startingPlayer,
                plays: hand.plays.map(play => ({
                    player: play.player,
                    playerName: GameState.getPlayerName(play.player),
                    tile: play.tile ? play.tile.toString() : null,
                    end: play.end,
                    isHuman: play.isHuman,
                    evaluation: play.evaluation,
                    aiRecommendation: play.aiRecommendation ? {
                        tile: play.aiRecommendation.tile ? play.aiRecommendation.tile.toString() : null,
                        end: play.aiRecommendation.end,
                        reasoning: play.aiRecommendation.reasoning
                    } : null
                })),
                result: hand.result ? {
                    reason: hand.result.reason,
                    winner: hand.result.winner,
                    winnerName: hand.result.winner >= 0 ? GameState.getTeamName(hand.result.winner) : 'Tie',
                    points: hand.result.points
                } : null
            }))
        };
    }
}

/**
 * The Debrief's grade for one play record ({tile, end, aiRecommendation,
 * turnAnalysis}): 'optimal' | 'good' | 'questionable' | 'mistake' | null.
 * The position analyzer (coach/PositionAnalyzer.js) grades its moves with this,
 * so both always agree.
 */
export function gradePlay(record) {
    return MatchHistory.prototype._evaluatePlay(record);
}
