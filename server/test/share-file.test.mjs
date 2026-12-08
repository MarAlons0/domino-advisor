// Export my games: the share sheet on phones and tablets, a download elsewhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shareOrDownload, canShareFile } from '../../docs/js/ui/shareFile.js';

const touch = { matchMedia: q => ({ matches: q === '(pointer: coarse)' }) };
const mouse = { matchMedia: () => ({ matches: false }) };

function setup({ win = touch, canShare = true, share = async () => {}, noShare = false } = {}) {
    const calls = { shared: [], downloaded: [] };
    const navigator = noShare ? {} : {
        canShare: (data) => (typeof canShare === 'function' ? canShare(data) : canShare),
        share: async (data) => { calls.shared.push(data); return share(data); },
    };
    const download = (name, text, type) => calls.downloaded.push({ name, text, type });
    return { env: { navigator, window: win, download }, calls };
}

test('a phone that can share files gets the share sheet with the JSON file', async () => {
    const { env, calls } = setup();
    const r = await shareOrDownload('7fichas-games-2026-12-08.json', '{"a":1}', 'application/json', env);
    assert.equal(r, 'shared');
    assert.equal(calls.downloaded.length, 0);
    const f = calls.shared[0].files[0];
    assert.equal(f.name, '7fichas-games-2026-12-08.json');
    assert.equal(f.type, 'application/json');
    assert.equal(await f.text(), '{"a":1}');
});

test('a computer downloads, even when its browser can share', async () => {
    const { env, calls } = setup({ win: mouse });
    assert.equal(await shareOrDownload('g.json', '{}', 'application/json', env), 'downloaded');
    assert.equal(calls.shared.length, 0);
    assert.deepEqual(calls.downloaded[0], { name: 'g.json', text: '{}', type: 'application/json' });
});

test('a browser without the share API, or that cannot share this file, downloads', async () => {
    for (const opts of [{ noShare: true }, { canShare: false }, { canShare: () => { throw new Error('x'); } }]) {
        const { env, calls } = setup(opts);
        assert.equal(await shareOrDownload('g.json', '{}', 'application/json', env), 'downloaded');
        assert.equal(calls.downloaded.length, 1);
    }
});

test('cancelling the share sheet does nothing; a failed share falls back to the download', async () => {
    const abort = Object.assign(new Error('cancel'), { name: 'AbortError' });
    let s = setup({ share: async () => { throw abort; } });
    assert.equal(await shareOrDownload('g.json', '{}', 'application/json', s.env), 'cancelled');
    assert.equal(s.calls.downloaded.length, 0);

    const denied = Object.assign(new Error('no'), { name: 'NotAllowedError' });
    s = setup({ share: async () => { throw denied; } });
    assert.equal(await shareOrDownload('g.json', '{}', 'application/json', s.env), 'downloaded');
    assert.equal(s.calls.downloaded.length, 1);
});

test('canShareFile needs a touch screen and a yes from canShare', () => {
    const file = new File(['{}'], 'g.json', { type: 'application/json' });
    assert.equal(canShareFile(file, { share() {}, canShare: () => true }, touch), true);
    assert.equal(canShareFile(file, { share() {}, canShare: () => true }, mouse), false);
    assert.equal(canShareFile(file, { share() {}, canShare: () => false }, touch), false);
    assert.equal(canShareFile(file, undefined, touch), false);
});

test('Stats uses it, and the hint says how it works in both languages', () => {
    const src = readFileSync(new URL('../../docs/js/ui/StatsUI.js', import.meta.url), 'utf8');
    assert.match(src, /import \{ shareOrDownload \} from '\.\/shareFile\.js'/);
    assert.match(src, /shareOrDownload\(name, json, 'application\/json'\)/);
    const tr = readFileSync(new URL('../../docs/js/i18n/translations.js', import.meta.url), 'utf8');
    assert.match(tr, /'stats\.export\.hint': 'Every move[^']*share sheet/);
    assert.match(tr, /'stats\.export\.hint': 'Todas las jugadas[^']*menú Compartir/);
});
