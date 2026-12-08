// The position before one move of a finished hand, as the position analyzer
// (coach/PositionAnalyzer.js) takes it: the moving seat's dealt hand and the
// moves before it. Used by the Debrief's Analyze buttons (docs/POSITION_ANALYZER.md §4A).

const keyOf = (tile) => `${tile.high}-${tile.low}`;
const parseShown = (s) => {
    // Final hands are saved as "[6|4]".
    const m = /^\[(\d)\|(\d)\]$/.exec(String(s));
    return m ? `${Math.max(+m[1], +m[2])}-${Math.min(+m[1], +m[2])}` : null;
};

/**
 * The seat's 7 dealt tiles: from the deal when it was kept (single player), else
 * the tiles it played in the hand plus the ones shown at the end (Play with friends
 * keeps only your own deal). Null when neither is known (a hand cut short).
 * @param {object} hand - a MatchHistory hand
 * @param {number} seat
 * @returns {string[]|null}
 */
export function dealtHand(hand, seat) {
    const kept = hand.startingHands?.[seat];
    if (Array.isArray(kept) && kept.length === 7) return [...kept];
    const final = hand.result?.finalHands?.[seat]?.tiles;
    if (!Array.isArray(final)) return null;
    const tiles = [
        ...hand.plays.filter(p => p.player === seat && p.tile).map(p => keyOf(p.tile)),
        ...final.map(parseShown),
    ];
    return tiles.length === 7 && tiles.every(Boolean) ? tiles : null;
}

/**
 * The analyzer's position just before hand.plays[index], from the mover's seat.
 * @param {object} hand - a MatchHistory hand
 * @param {number} index - the play to analyze (a tile played, not a pass)
 * @param {object} [opts]
 * @param {number[]} [opts.humanSeats] - seats that are people (default: you, seat 0)
 * @returns {{position: object, played: {tile: string, end: string|null}}|null}
 *   null when the move can't be analyzed (a pass, or the dealt hand isn't known)
 */
export function positionBefore(hand, index, { humanSeats = [0] } = {}) {
    const play = hand?.plays?.[index];
    if (!play || !play.tile) return null;
    const seat = play.player;
    const dealt = dealtHand(hand, seat);
    if (!dealt) return null;
    const moves = hand.plays.slice(0, index).map((p, i) => [
        p.player,
        p.tile ? keyOf(p.tile) : null,
        p.tile && i > 0 ? (p.end === 'right' ? 'R' : 'L') : null,
    ]);
    const salida = index === 0 || play.stateSnapshot?.chainSize === 0;
    return {
        position: {
            seat,
            hand: dealt,
            moves,
            matchScores: play.stateSnapshot?.matchScores ? [...play.stateSnapshot.matchScores] : [0, 0],
            isFirstHand: hand.handNumber === 1,
            humanSeats,
        },
        played: { tile: keyOf(play.tile), end: salida ? null : play.end },
    };
}
