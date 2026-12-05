/**
 * Pass marks: the numbers each player has passed on this hand.
 *
 * A pass is public: everyone at the table saw that the player had neither open
 * end. The table keeps those numbers by each seat until the hand ends, so nobody
 * has to remember them or dig through the log.
 *
 * Read from the hand's play history (not from pass events), so a reload or a
 * multiplayer reconnect mid-hand shows the same marks as before.
 */

/**
 * @param {Array<{player:number, tile:object|null, stateSnapshot:object|null}>} plays
 *        The current hand's plays (MatchHistory.currentHand.plays); a pass has no tile.
 * @returns {number[][]} Per local seat 0-3, the numbers passed on, ascending.
 */
export function passedNumbers(plays) {
    const sets = [new Set(), new Set(), new Set(), new Set()];
    for (const p of plays || []) {
        if (p.tile || !sets[p.player]) continue;
        const s = p.stateSnapshot;
        if (!s || !s.chainSize) continue;
        for (const n of [s.leftEnd, s.rightEnd]) {
            if (Number.isInteger(n)) sets[p.player].add(n);
        }
    }
    return sets.map(set => [...set].sort((a, b) => a - b));
}
