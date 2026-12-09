#!/usr/bin/env node
// Real table vs. the app: puts the games people play in 7 Fichas (Stats →
// Export my games files) next to the games the club logs in Domino Tracker,
// with 95% intervals, to see whether a hand in the app plays out like a hand
// at the table.
//
//   node tools/table-vs-app.js [DATA_DIR]                    fetch the Tracker, report
//   node tools/table-vs-app.js [DATA_DIR] --tracker FILE     use a saved Tracker download
//   node tools/table-vs-app.js [DATA_DIR] --save-tracker FILE  fetch, save it, report
//   node tools/table-vs-app.js [DATA_DIR] --json             the numbers as JSON
//   options: --sims N (bootstrap resamples, default 2000), --api URL (Tracker API base)
//
// DATA_DIR (default ~/Documents/7fichas-data) is private and never in this repo:
//   mario/*.json            Mario's exports (any number of devices)
//   friends/friend-NN.json  one file per friend, by arrival, no names
//   people.json (optional)  {"mario": "Mario", "friend-01": "<Tracker name>"}:
//                           adds each person's own table games next to their app games.
// Exports overlap (each holds everything a device has), so a match seen twice counts once.
//
// Both sides use the same rules: target 100, the winning team scores the losers' pips
// (on a cerrado too), and a zapato is a game the loser ends with 0.
//
// Definitions
// - Leading team: the team that won the previous hand leads the next one (the app and
//   the club both play it that way). Hand 1, and a hand after a tie, have no leader here.
// - "You" in the app is seat 0 (team 0); only matches of one person against three Master
//   seats are used. At the table, a person's team is the team they sat on.
// - Intervals: bootstrap over whole games (hands in one game aren't independent), seeded,
//   so the same data gives the same numbers. "app − table" resamples both sides.

import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';

// ── Arguments ───────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const valued = new Set(['--tracker', '--save-tracker', '--sims', '--api']);
const positional = argv.filter((a, i) => !a.startsWith('--') && !valued.has(argv[i - 1]));
const DATA_DIR = positional[0] || join(homedir(), 'Documents', '7fichas-data');
const SIMS = Number(opt('--sims') || 2000);
const API = opt('--api') || 'https://domino-tracker-api.onrender.com/api';
const AS_JSON = argv.includes('--json');

// ── Seeded random numbers (mulberry32) ──────────────────────────────────────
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

// ── Common game shape ───────────────────────────────────────────────────────
// { hands: [{ winner: 0|1|-1, points, closed: bool|null }], final: [a, b] | null, me: 0|1|null }
// Team 0 is the person's team when there is one ("me"), else the Tracker's team 1.

// App exports → games, per person.
const matchId = (m) => `${m.date}|${createHash('sha1').update(JSON.stringify((m.hands || []).map(h => h.start))).digest('hex').slice(0, 12)}`;

function readExport(file) {
    const d = JSON.parse(readFileSync(file, 'utf8'));
    if (d.kind !== 'game-logs' || !Array.isArray(d.matches)) throw new Error(`${file} is not a 7 Fichas game-log export`);
    if (d.format !== 1) console.warn(`Warning: ${file} has export format ${d.format}; this reader knows format 1.`);
    return d;
}

function appGames(files) {
    const seen = new Map();
    let duplicates = 0, skipped = 0;
    for (const f of files) {
        for (const m of readExport(f).matches) {
            const id = matchId(m);
            if (seen.has(id)) { duplicates++; continue; }
            seen.set(id, m);
        }
    }
    const games = [];
    for (const m of seen.values()) {
        const lv = m.levels || [];
        if (lv[0] !== 'human' || !lv.slice(1).every(l => l === 'master') || !m.hands?.length) { skipped++; continue; }
        games.push({
            date: m.date,
            me: 0,
            final: m.winner === 0 || m.winner === 1 ? m.score : null,
            hands: m.hands.map(h => ({
                winner: h.result?.winner ?? -1,
                points: h.result?.points ?? 0,
                closed: h.result?.reason === 'closed' || h.result?.reason === 'blocked',
                opener: h.opener,
            })),
        });
    }
    return { games, duplicates, skipped };
}

function loadApp(dir) {
    const people = {};
    const add = (who, f) => (people[who] ||= []).push(f);
    const mdir = join(dir, 'mario');
    if (existsSync(mdir)) for (const f of readdirSync(mdir)) if (f.endsWith('.json')) add('mario', join(mdir, f));
    const fdir = join(dir, 'friends');
    if (existsSync(fdir)) for (const f of readdirSync(fdir)) if (/^friend-\d+\.json$/.test(f)) add(f.replace(/\.json$/, ''), join(fdir, f));
    const out = {};
    for (const [who, files] of Object.entries(people).sort()) out[who] = { files: files.length, ...appGames(files) };
    return out;
}

// Tracker → games (all), and per Tracker name.
async function fetchTracker() {
    const get = async (u) => {
        for (let i = 0; ; i++) {   // Render's free tier can answer 502 while waking up
            const r = await fetch(API + u, { signal: AbortSignal.timeout(180000) });
            if (r.ok) return r.json();
            if (r.status < 500 || i === 2) throw new Error(`Tracker ${u}: HTTP ${r.status}`);
        }
    };
    const sessions = await get('/sessions');
    const details = [];
    for (let i = 0; i < sessions.length; i += 4) {
        details.push(...await Promise.all(sessions.slice(i, i + 4).map(s => get(`/sessions/${s.id}/games`))));
    }
    return { fetchedAt: new Date().toISOString(), sessions, details };
}

function trackerGames(raw, name = null) {
    const games = [];
    for (const d of raw.details) {
        for (const g of d.games) {
            if (!g.hands?.length || g.status === 'abandoned') continue;
            const t1 = [g.team1.player1, g.team1.player2], t2 = [g.team2.player1, g.team2.player2];
            let mine = null;                                   // the person's team, as 1 or 2
            if (name) {
                if (t1.includes(name)) mine = 1;
                else if (t2.includes(name)) mine = 2;
                else continue;
            }
            const us = mine ?? 1;                              // this team becomes team 0
            const hands = [...g.hands]
                .sort((a, b) => a.hand_number - b.hand_number || String(a.created_at).localeCompare(String(b.created_at)))
                .map(h => ({ winner: h.winning_team === us ? 0 : 1, points: h.points, closed: null }));
            const s1 = g.team1.score, s2 = g.team2.score;
            games.push({
                date: g.started_at,
                me: name ? 0 : null,
                final: g.status === 'completed' ? (us === 1 ? [s1, s2] : [s2, s1]) : null,
                hands,
            });
        }
    }
    return games;
}

// ── Statistics (each returns [numerator, denominator] so the bootstrap can pool) ──
const STATS = [
    { key: 'pointsPerHand', label: 'Points per hand (average)', fmt: 'n',
      f: gs => { let s = 0, n = 0; for (const g of gs) for (const h of g.hands) if (h.winner >= 0) { s += h.points; n++; } return [s, n]; } },
    { key: 'bigHands', label: 'Hands worth 30+ points', fmt: '%',
      f: gs => { let s = 0, n = 0; for (const g of gs) for (const h of g.hands) if (h.winner >= 0) { s += h.points >= 30; n++; } return [s, n]; } },
    { key: 'handsPerGame', label: 'Hands per game (finished games)', fmt: 'n',
      f: gs => { let s = 0, n = 0; for (const g of gs) if (g.final) { s += g.hands.length; n++; } return [s, n]; } },
    { key: 'leaderWins', label: 'Leading team wins the hand', fmt: '%',
      f: gs => { let s = 0, n = 0; for (const g of gs) for (let i = 1; i < g.hands.length; i++) {
          const p = g.hands[i - 1].winner, w = g.hands[i].winner; if (p < 0 || w < 0) continue; s += p === w; n++; } return [s, n]; } },
    { key: 'zapato', label: 'Zapatos (loser ends with 0)', fmt: '%',
      f: gs => { let s = 0, n = 0; for (const g of gs) if (g.final) { s += Math.min(...g.final) === 0; n++; } return [s, n]; } },
    { key: 'margin', label: 'Final margin (points)', fmt: 'n',
      f: gs => { let s = 0, n = 0; for (const g of gs) if (g.final) { s += Math.abs(g.final[0] - g.final[1]); n++; } return [s, n]; } },
    { key: 'cerrado', label: 'Hands ended by cerrado', fmt: '%',
      f: gs => { let s = 0, n = 0; for (const g of gs) for (const h of g.hands) if (h.closed !== null) { s += h.closed; n++; } return [s, n]; } },
    { key: 'myHands', label: "Person's team wins the hand", fmt: '%', person: true,
      f: gs => { let s = 0, n = 0; for (const g of gs) if (g.me !== null) for (const h of g.hands) if (h.winner >= 0) { s += h.winner === g.me; n++; } return [s, n]; } },
    { key: 'myGames', label: "Person's team wins the game", fmt: '%', person: true,
      f: gs => { let s = 0, n = 0; for (const g of gs) if (g.me !== null && g.final) { s += g.final[0] > g.final[1]; n++; } return [s, n]; } },
];

const ratio = ([a, b]) => (b ? a / b : NaN);
const quant = (xs, q) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN; };

function resample(gs, r) { const out = new Array(gs.length); for (let i = 0; i < gs.length; i++) out[i] = gs[Math.floor(r() * gs.length)]; return out; }

/** Value, 95% interval and the sample size of one stat on one set of games. */
function summarize(stat, gs, seed) {
    const [num, den] = stat.f(gs);
    if (!den) return null;
    const r = rng(seed), boots = [];
    for (let i = 0; i < SIMS; i++) boots.push(ratio(stat.f(resample(gs, r))));
    return { value: num / den, lo: quant(boots, 0.025), hi: quant(boots, 0.975), n: den, games: gs.length, boots };
}

function diff(a, b) {
    if (!a || !b) return null;
    const d = a.boots.map((x, i) => x - b.boots[i]);
    return { value: a.value - b.value, lo: quant(d, 0.025), hi: quant(d, 0.975) };
}

// ── Report ──────────────────────────────────────────────────────────────────
function fmt(stat, v) {
    if (v === undefined || v === null || !Number.isFinite(v)) return '—';
    return stat.fmt === '%' ? `${(100 * v).toFixed(1)}%` : v.toFixed(1);
}
function cell(stat, s) { return s ? `${fmt(stat, s.value)} (${fmt(stat, s.lo)}–${fmt(stat, s.hi)})` : '—'; }
function dcell(stat, d) {
    if (!d) return '—';
    const k = stat.fmt === '%' ? 100 : 1, u = stat.fmt === '%' ? ' pts' : '';
    const sign = (x) => `${x >= 0 ? '+' : ''}${(k * x).toFixed(1)}`;
    const sure = d.lo > 0 || d.hi < 0 ? ' *' : '';
    return `${sign(d.value)}${u} (${sign(d.lo)} to ${sign(d.hi)})${sure}`;
}

function table(title, cols, stats) {
    const head = ['', ...cols.map(c => c.name)];
    const rows = stats.map(st => [st.label, ...cols.map(c => c.cell(st))]);
    const w = head.map((_, i) => Math.max(...[head, ...rows].map(r => String(r[i]).length)));
    const line = (r) => r.map((x, i) => String(x).padEnd(w[i])).join('  ');
    console.log(`\n${title}\n${'─'.repeat(title.length)}`);
    console.log(line(head));
    for (const r of rows) console.log(line(r));
}

async function main() {
    // Tracker data.
    let tracker;
    if (opt('--tracker')) tracker = JSON.parse(readFileSync(opt('--tracker'), 'utf8'));
    else {
        if (!AS_JSON) console.error(`Fetching Domino Tracker results from ${API} …`);
        tracker = await fetchTracker();
        if (opt('--save-tracker')) writeFileSync(opt('--save-tracker'), JSON.stringify(tracker));
    }
    const app = loadApp(DATA_DIR);
    const peopleFile = join(DATA_DIR, 'people.json');
    const names = existsSync(peopleFile) ? JSON.parse(readFileSync(peopleFile, 'utf8')) : {};

    const table0 = trackerGames(tracker);
    const appAll = Object.values(app).flatMap(p => p.games);
    if (!appAll.length) { console.error(`No app games found in ${DATA_DIR}.`); process.exit(1); }

    // Same seed per stat on every side, so each comparison resamples alike.
    const sum = (gs, st, i) => summarize(st, gs, 1000 + i);
    const overall = STATS.filter(s => !s.person).map((st, i) => {
        const a = sum(appAll, st, i), t = sum(table0, st, i);
        return { st, app: a, table: t, diff: diff(a, t) };
    });

    const persons = Object.keys(app).map(who => {
        const tname = names[who];
        const tgames = tname ? trackerGames(tracker, tname) : [];
        const rows = STATS.map((st, i) => {
            const a = sum(app[who].games, st, i), t = tgames.length ? sum(tgames, st, i) : null;
            return { st, app: a, table: t, diff: diff(a, t) };
        });
        return { who, tname, app: app[who], tableGames: tgames.length, rows };
    });

    if (AS_JSON) {
        const strip = (s) => (s ? { value: s.value, lo: s.lo, hi: s.hi, n: s.n, games: s.games } : null);
        const pack = (rows) => Object.fromEntries(rows.map(r => [r.st.key, { app: strip(r.app), table: strip(r.table), diff: r.diff }]));
        console.log(JSON.stringify({
            trackerFetchedAt: tracker.fetchedAt ?? null, sims: SIMS,
            appGames: appAll.length, tableGames: table0.length,
            overall: pack(overall),
            people: persons.map(p => ({ who: p.who, tracker: p.tname ?? null, appGames: p.app.games.length, tableGames: p.tableGames, stats: pack(p.rows) })),
        }, null, 2));
        return;
    }

    const totalHands = (gs) => gs.reduce((s, g) => s + g.hands.length, 0);
    console.log(`Real table (Domino Tracker) vs. 7 Fichas (people against 3 Master seats)`);
    console.log(`Tracker: ${table0.length} games, ${totalHands(table0)} hands${tracker.fetchedAt ? ` (fetched ${tracker.fetchedAt.slice(0, 16).replace('T', ' ')})` : ''}`);
    for (const p of persons) {
        const a = p.app;
        console.log(`App, ${p.who}: ${a.files} file(s), ${a.games.length} matches, ${totalHands(a.games)} hands` +
            (a.duplicates ? `, ${a.duplicates} duplicate(s) skipped` : '') + (a.skipped ? `, ${a.skipped} not vs. 3 Master skipped` : ''));
    }
    console.log(`Values with 95% intervals (${SIMS} bootstrap resamples over games). * = the interval of the difference excludes 0.`);

    table('Everyone', [
        { name: 'Table', cell: st => cell(st, overall.find(r => r.st === st).table) },
        { name: 'App', cell: st => cell(st, overall.find(r => r.st === st).app) },
        { name: 'App − table', cell: st => dcell(st, overall.find(r => r.st === st).diff) },
    ], overall.map(r => r.st));

    for (const p of persons) {
        const label = p.tname ? `${p.who} (at the table: ${p.tname}, ${p.tableGames} games)` : `${p.who} (no Tracker name in people.json)`;
        const shown = p.rows.filter(r => r.st.person || r.st.key === 'pointsPerHand' || r.st.key === 'leaderWins' || r.st.key === 'cerrado');
        table(label, [
            { name: 'Table', cell: st => cell(st, p.rows.find(r => r.st === st).table) },
            { name: 'App', cell: st => cell(st, p.rows.find(r => r.st === st).app) },
            { name: 'App − table', cell: st => dcell(st, p.rows.find(r => r.st === st).diff) },
        ], shown.map(r => r.st));
    }
    console.log(`\nThe Tracker doesn't record how a hand ended, so cerrados are app-only.`);
    console.log(`In the app the person's partner is Master; at the table all four are people.`);
}

main().catch(e => { console.error(e.message || e); process.exit(1); });
