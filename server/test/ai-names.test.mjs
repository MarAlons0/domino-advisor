// Named AI players (UX-B): each level is a different person, one name per seat.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { AI_NAMES, aiName } = await import('../../docs/js/models/aiNames.js');
const { GameState } = await import('../../docs/js/models/GameState.js');
const { HandTracker } = await import('../../docs/js/ai/HandTracker.js');

test('every level has four different names, and no name is used by two levels', () => {
    const all = Object.values(AI_NAMES).flat();
    assert.deepEqual(Object.keys(AI_NAMES).sort(), ['beginner', 'experienced', 'master']);
    for (const list of Object.values(AI_NAMES)) assert.equal(new Set(list).size, 4);
    assert.equal(new Set(all).size, all.length);
});

test('aiName: by level and seat; three Masters are three people', () => {
    assert.equal(aiName('beginner', 1), AI_NAMES.beginner[1]);
    assert.equal(new Set([1, 2, 3].map(s => aiName('master', s))).size, 3);
    assert.equal(aiName('nonsense', 2), AI_NAMES.master[2], 'unknown level → Master');
    assert.equal(aiName('experienced', 5), AI_NAMES.experienced[1], 'seat wraps');
});

test('names reach the game text: GameState and HandTracker use the overrides', () => {
    const before = GameState.nameOverrides;
    try {
        GameState.nameOverrides = [null, 'Cuco', 'Doña Carmen', 'Tito'];
        assert.equal(GameState.getPlayerName(2), 'Doña Carmen');
        assert.equal(new HandTracker().getPlayerName(3), 'Tito');
        GameState.nameOverrides = null;
        assert.notEqual(GameState.getPlayerName(2), 'Doña Carmen', 'no overrides → role label');
    } finally {
        GameState.nameOverrides = before;
    }
});

test('the memory aid: a seat keeps its letter at every level (A after you, B partner, C before you)', () => {
    const letter = (name) => name.replace(/^Doña |^Don /, '')[0];
    for (let seat = 0; seat < 4; seat++) {
        const letters = Object.values(AI_NAMES).map(list => letter(list[seat]));
        assert.equal(new Set(letters).size, 1, `seat ${seat}: ${letters}`);
        assert.equal(letters[0], 'DABC'[seat]);
    }
    assert.match(aiName('master', 2), /^Don |^Doña /, 'Master is Don/Doña');
});
