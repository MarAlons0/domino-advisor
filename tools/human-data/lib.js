// Human play data (docs/HUMAN_DATA.md): Export my games files → one row per
// decision of the person, replayed with the app's own engine.
//
// Import after stubbing localStorage (the engine pulls in i18n at load), as
// build.js and the tests do.

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { replayPosition } from '../../docs/js/coach/PositionAnalyzer.js';
import { Rules } from '../../docs/js/engine/Rules.js';
import { HABITS } from '../personas.js';

export const ROW_VERSION = 1;

// ── Reading exports ─────────────────────────────────────────────────────────

/** A match's ID: its save time plus a hash of the deal (as tools/human-games.js). */
export const matchId = (m) =>
    `${m.date}|${createHash('sha1').update(JSON.stringify((m.hands || []).map(h => h.start))).digest('hex').slice(0, 12)}`;

export function readExport(file) {
    const d = JSON.parse(readFileSync(file, 'utf8'));
    if (d.kind !== 'game-logs' || !Array.isArray(d.matches)) throw new Error(`${file} is not a 7 Fichas game-log export`);
    if (d.format !== 1) throw new Error(`${file} has export format ${d.format}; this reader knows format 1`);
    return d;
}

/** The export files in a data folder, by person: mario/*.json, friends/friend-NN.json. */
export function listFiles(dir) {
    const out = [];
    const mdir = join(dir, 'mario');
    if (existsSync(mdir)) for (const f of readdirSync(mdir).sort()) if (f.endsWith('.json')) out.push({ person: 'mario', path: join(mdir, f) });
    const fdir = join(dir, 'friends');
    if (existsSync(fdir)) for (const f of readdirSync(fdir).sort()) if (/^friend-\d+\.json$/.test(f)) out.push({ person: f.replace(/\.json$/, ''), path: join(fdir, f) });
    return out;
}

/**
 * Every distinct match, with who played it and which file it came from. A match in
 * more than one file counts once; one in two people's files is an error.
 */
export function loadMatches(files) {
    const seen = new Map();
    let duplicates = 0;
    for (const { person, path } of files) {
        const d = readExport(path);
        for (const m of d.matches) {
            const id = matchId(m);
            const prev = seen.get(id);
            if (prev) {
                if (prev.person !== person) throw new Error(`Match ${id} is in ${prev.file} (${prev.person}) and ${basename(path)} (${person})`);
                duplicates++;
                continue;
            }
            seen.set(id, { id, person, file: basename(path), match: m });
        }
    }
    const matches = [...seen.values()].sort((a, b) => (a.match.date ?? '').localeCompare(b.match.date ?? ''));
    return { matches, duplicates };
}

/** One person against three Master seats: the matches the dataset uses for now. */
export const isVsMaster = (m) => (m.levels || [])[0] === 'human' && (m.levels || []).slice(1).every(l => l === 'master');

// ── Features ────────────────────────────────────────────────────────────────

const SIDE = { left: 'L', right: 'R' };
const pips = (t) => t.high + t.low;

/** The suit a hand is longest in (ties → more pips in it), as tools/personas.js. */
export function longestSuit(tiles) {
    let best = -1, bestCount = 0, bestPips = -1;
    for (let v = 0; v <= 6; v++) {
        const inSuit = tiles.filter(t => t.hasValue(v));
        const p = inSuit.reduce((s, t) => s + pips(t), 0);
        if (inSuit.length > bestCount || (inSuit.length === bestCount && p > bestPips)) {
            best = v; bestCount = inSuit.length; bestPips = p;
        }
    }
    return { suit: best, count: bestCount };
}

/** The number a move leaves showing (null on the salida). */
function exposedAfter(move, chain) {
    if (chain.isEmpty()) return null;
    const on = move.end === 'left' ? chain.leftEnd : chain.rightEnd;
    return move.tile.isDouble() ? move.tile.high : move.tile.getOtherValue(on);
}

function closes(move, chain) {
    const c = chain.clone();
    c.play(move.tile, move.end, 0);
    return c.isClosed();
}

/**
 * Each persona habit whose situation applies: which legal moves are its move (X).
 * Same rules as PersonaPlayer._situation in tools/personas.js (the test habit
 * holdDoubleCtx is left out). Returns { name: isX(move) } for the habits that apply
 * (both X and non-X moves exist).
 */
export function habitSituations(legal, state, ai) {
    const chain = state.chain;
    const tiles = state.hands[0].getTiles();
    const out = {};
    for (const name of HABITS) {
        let isX = null;
        switch (name) {
            case 'close':
                isX = (m) => closes(m, chain);
                break;
            case 'holdBack': {
                const { suit, count } = longestSuit(tiles);
                if (tiles.length >= 5 && count >= 4) isX = (m) => !m.tile.hasValue(suit);
                break;
            }
            case 'leadLongest':
                if (chain.isEmpty()) { const { suit } = longestSuit(tiles); isX = (m) => m.tile.hasValue(suit); }
                break;
            case 'partnerSupport': {
                const ps = ai.signaledSuits[2];
                if (!chain.isEmpty() && ps != null && (chain.leftEnd === ps) !== (chain.rightEnd === ps)) {
                    const partnerEnd = chain.leftEnd === ps ? 'left' : 'right';
                    isX = (m) => m.end !== partnerEnd;
                }
                break;
            }
            case 'suitLoyalty': {
                const mine = ai.signaledSuits[0];
                if (!chain.isEmpty() && mine != null) isX = (m) => exposedAfter(m, chain) === mine;
                break;
            }
            case 'doublesEarly':
                if (tiles.length >= 4) isX = (m) => m.tile.isDouble();
                break;
            case 'heavyFirst': {
                const max = Math.max(...legal.map(m => pips(m.tile)));
                isX = (m) => pips(m.tile) === max;
                break;
            }
        }
        if (!isX) continue;
        const nx = legal.filter(isX).length;
        if (nx > 0 && nx < legal.length) out[name] = isX;
    }
    return out;
}

/** The legal move a [tile, side] refers to (on equal ends either side is the same move). */
function findMove(legal, tileKey, side, chain) {
    if (!tileKey) return null;
    const same = legal.filter(m => m.tile.toKey() === tileKey);
    if (same.length <= 1 || chain.isEmpty() || chain.leftEnd === chain.rightEnd) return same[0] ?? null;
    const end = side === 'L' ? 'left' : side === 'R' ? 'right' : null;
    return same.find(m => m.end === end) ?? null;
}

const normKey = (k) => { if (!k) return k; const [a, b] = k.split('-').map(Number); return a >= b ? `${a}-${b}` : `${b}-${a}`; };

/**
 * The person's decisions in one match: one row per turn of seat 0 with a legal
 * move. Problems (a hand the engine can't replay) are returned, not thrown.
 */
export function decisionsFromMatch({ id, person, file, match }) {
    const rows = [];
    const problems = [];
    let scoreBefore = [0, 0];
    for (const hand of match.hands || []) {
        const start = hand.start?.[0];
        const moves = hand.moves || [];
        if (!start || start.length !== 7) { problems.push({ match: id, hand: hand.n, error: 'no dealt hand' }); continue; }
        const isFirstHand = hand.n === 1;
        let turn = 0;
        for (let i = 0; i < moves.length; i++) {
            const mv = moves[i];
            if (mv[0] !== 0 || mv[1] == null) continue;   // not the person, or a pass
            turn++;
            let rp;
            try {
                rp = replayPosition({
                    seat: 0, hand: start, moves: moves.slice(0, i).map(m => [m[0], m[1], m[2]]),
                    matchScores: scoreBefore, isFirstHand, humanSeats: [0],
                });
            } catch (e) {
                problems.push({ match: id, hand: hand.n, move: i, error: e.code || e.message });
                break;
            }
            const { ai, tracker, state } = rp;
            const chain = state.chain;
            const legal = Rules.getValidMoves(state.hands[0], chain, state.isFirstHand && chain.isEmpty());
            const played = findMove(legal, normKey(mv[1]), mv[2], chain);
            if (!played) { problems.push({ match: id, hand: hand.n, move: i, error: 'played move not legal' }); break; }
            const coach = mv[5] && typeof mv[5] === 'object' ? mv[5] : {};
            const genin = coach.genin ? findMove(legal, normKey(coach.genin[0]), coach.genin[1], chain) : null;
            const situations = habitSituations(legal, state, ai);
            const habits = {};
            for (const [name, isX] of Object.entries(situations)) habits[name] = { x: isX(played), geninX: genin ? isX(genin) : null };
            const moveOut = (m) => (m ? { tile: m.tile.toKey(), end: chain.isEmpty() ? null : SIDE[m.end] } : null);
            const r = hand.result || {};
            rows.push({
                v: ROW_VERSION, person, file, match: id, appVersion: match.version ?? null, date: match.date ?? null,
                hand: hand.n, move: i, turn,
                isFirstHand, salida: chain.isEmpty(), forced: legal.length === 1,
                scoreBefore: [...scoreBefore],
                ends: chain.isEmpty() ? null : [chain.leftEnd, chain.rightEnd],
                tiles: state.hands[0].getTiles().map(t => t.toKey()),
                counts: state.hands.map(h => h.size()),
                lacks: { 1: [...tracker.getKnownFacts(1).deadSuits].sort(), 2: [...tracker.getKnownFacts(2).deadSuits].sort(), 3: [...tracker.getKnownFacts(3).deadSuits].sort() },
                signaled: [...ai.signaledSuits],
                legal: legal.map(m => ({ ...moveOut(m), pips: pips(m.tile), double: m.tile.isDouble(), closes: closes(m, chain), exposes: exposedAfter(m, chain) })),
                played: moveOut(played),
                genin: moveOut(genin),
                grade: coach.grade ?? null,
                asked: !!coach.asked,
                habits,
                outcome: { won: r.winner === 0 ? true : r.winner === 1 ? false : null, points: r.points ?? null, reason: r.reason ?? null },
            });
        }
        if (hand.result?.score) scoreBefore = [...hand.result.score];
    }
    return { rows, problems };
}

// ── Summary ─────────────────────────────────────────────────────────────────

/** Persona strength from the rates: people's P(x) against Genín's q (docs/HUMAN_DATA.md §4). */
export function habitStrength(px, q) {
    if (!Number.isFinite(px) || !Number.isFinite(q)) return NaN;
    if (px >= q) return q >= 1 ? 0 : (px - q) / (1 - q);
    return q <= 0 ? 0 : -(1 - px / q);
}

function rng(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const quant = (xs, q) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN; };

/** Enough situations for a ±0.1 read of a rate near one half. */
export const ENOUGH = 100;

/**
 * Counts and habit rates. Intervals: bootstrap over matches (a person's decisions
 * in one match aren't independent), seeded.
 */
export function summarize(rows, { sims = 1000, seed = 7 } = {}) {
    const people = {};
    for (const r of rows) {
        const p = (people[r.person] ||= { matches: new Set(), hands: new Set(), decisions: 0, forced: 0, graded: 0, agree: 0, grades: {} });
        p.matches.add(r.match); p.hands.add(`${r.match}|${r.hand}`);
        if (r.forced) { p.forced++; continue; }
        p.decisions++;
        if (r.grade) { p.graded++; p.grades[r.grade] = (p.grades[r.grade] || 0) + 1; if (r.grade === 'optimal' || r.grade === 'good') p.agree++; }
    }
    const byPerson = Object.fromEntries(Object.entries(people).sort().map(([k, p]) => [k, {
        matches: p.matches.size, hands: p.hands.size, decisions: p.decisions, forced: p.forced,
        graded: p.graded, agreement: p.graded ? p.agree / p.graded : null, grades: p.grades,
    }]));

    const choice = rows.filter(r => !r.forced);
    const matches = [...new Set(choice.map(r => r.match))];
    const byMatch = new Map(matches.map(m => [m, []]));
    for (const r of choice) byMatch.get(r.match).push(r);

    const rates = (rs, name) => {
        let n = 0, x = 0, g = 0;
        for (const r of rs) { const h = r.habits[name]; if (!h || h.geninX == null) continue; n++; x += h.x; g += h.geninX; }
        return { n, px: n ? x / n : NaN, q: n ? g / n : NaN };
    };
    const habits = {};
    HABITS.forEach((name, i) => {
        const all = rates(choice, name);
        const r = rng(seed + i), wb = [], pb = [];
        for (let s = 0; s < sims; s++) {
            const sample = [];
            for (let k = 0; k < matches.length; k++) sample.push(...byMatch.get(matches[Math.floor(r() * matches.length)]));
            const b = rates(sample, name);
            pb.push(b.px); wb.push(habitStrength(b.px, b.q));
        }
        const perPerson = {};
        for (const person of Object.keys(byPerson)) {
            const pr = rates(choice.filter(x => x.person === person), name);
            perPerson[person] = { n: pr.n, px: pr.px, q: pr.q };
        }
        habits[name] = {
            n: all.n, px: all.px, q: all.q,
            pxLo: quant(pb, 0.025), pxHi: quant(pb, 0.975),
            w: habitStrength(all.px, all.q), wLo: quant(wb, 0.025), wHi: quant(wb, 0.975),
            enough: all.n >= ENOUGH, perPerson,
        };
    });
    return { rows: rows.length, decisions: choice.length, matches: matches.length, byPerson, habits };
}
