// Pass marks on the table: the numbers each seat has passed on this hand, read
// from the hand's play history (docs/js/ui/passMarks.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { passedNumbers, initialMemoryAids } from '../../docs/js/ui/passMarks.js';
import { Game } from '../../docs/js/engine/Game.js';

const pass = (player, leftEnd, rightEnd) => ({ player, tile: null, stateSnapshot: { chainSize: 3, leftEnd, rightEnd } });
const play = (player) => ({ player, tile: { toKey: () => '6-6' }, stateSnapshot: { chainSize: 1, leftEnd: 6, rightEnd: 6 } });

test('a pass marks both open ends for that seat only', () => {
    assert.deepEqual(passedNumbers([play(0), pass(1, 5, 2)]), [[], [2, 5], [], []]);
});

test('ends equal on both sides mark one number', () => {
    assert.deepEqual(passedNumbers([pass(3, 4, 4)]), [[], [], [], [4]]);
});

test('several passes add up, ascending, without repeats', () => {
    const plays = [pass(2, 6, 1), play(3), pass(2, 1, 0), pass(0, 3, 3), pass(2, 6, 6)];
    assert.deepEqual(passedNumbers(plays), [[3], [], [0, 1, 6], []]);
});

test('plays, a missing history and records without a snapshot mark nothing', () => {
    assert.deepEqual(passedNumbers(undefined), [[], [], [], []]);
    assert.deepEqual(passedNumbers([play(1), { player: 2, tile: null, stateSnapshot: null }]), [[], [], [], []]);
});

test('matches every pass the engine reports, hand by hand', () => {
    const game = new Game();
    const seen = [[], [], [], []].map(() => new Set());
    let checkedPasses = 0, hands = 0;
    game.onPass = ({ player }) => {
        const { leftEnd, rightEnd } = game.getState().chain;
        seen[player].add(leftEnd).add(rightEnd);
        checkedPasses++;
    };
    game.onHandEnd = () => {
        const fromHistory = passedNumbers(game.getMatchHistory().currentHand.plays);
        assert.deepEqual(fromHistory, seen.map(s => [...s].sort((a, b) => a - b)));
        hands++;
    };
    game.newMatch();
    for (let step = 0; step < 5000 && game.getState().gamePhase !== 'matchOver'; step++) {
        const st = game.getState();
        if (st.gamePhase === 'handOver') {
            for (const s of seen) s.clear();
            game.newHand();
            // A new hand starts with no marks.
            assert.deepEqual(passedNumbers(game.getMatchHistory().currentHand.plays), [[], [], [], []]);
            continue;
        }
        const moves = game.getValidMoves();
        if (moves.length) game.playTurn(moves[0].tile, moves[0].end);
        else game.pass();
    }
    assert.ok(hands > 0, 'played at least one hand');
    assert.ok(checkedPasses > 0, 'saw at least one pass');
});

test('memory aids: the saved choice, else on for a new player and off on a device that has played', () => {
    assert.equal(initialMemoryAids(null, undefined), true);
    assert.equal(initialMemoryAids(null, { matches: { played: 0 }, hands: { played: 0 } }), true);
    assert.equal(initialMemoryAids(null, { matches: { played: 0 }, hands: { played: 1 } }), false);
    assert.equal(initialMemoryAids('1', { matches: { played: 40 } }), true);
    assert.equal(initialMemoryAids('0', null), false);
});
