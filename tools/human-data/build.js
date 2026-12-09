#!/usr/bin/env node
// Build the human decision dataset (docs/HUMAN_DATA.md) from the private data
// folder and print what it holds.
//
//   node tools/human-data/build.js [DATA_DIR]          build derived/, print the report
//   node tools/human-data/build.js [DATA_DIR] --json   print the summary as JSON
//   options: --sims N (bootstrap resamples, default 1000)
//
// DATA_DIR defaults to ~/Documents/7fichas-data (never inside this repo). Writes
// DATA_DIR/derived/decisions.jsonl (one row per decision) and summary.json.
// Rerun after every new file: the output is rebuilt from scratch.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const { listFiles, loadMatches, isVsMaster, decisionsFromMatch, summarize, ENOUGH } = await import('./lib.js');
const { POPULATION, HOLD_BACK_SHARE } = await import('../personas.js');

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const positional = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--sims');
const DATA_DIR = positional[0] || join(homedir(), 'Documents', '7fichas-data');
const SIMS = Number(opt('--sims') || 1000);

const files = listFiles(DATA_DIR);
if (!files.length) { console.error(`No export files in ${DATA_DIR} (mario/*.json, friends/friend-NN.json).`); process.exit(1); }
const { matches, duplicates } = loadMatches(files);
const used = matches.filter(m => isVsMaster(m.match));

const rows = [];
const problems = [];
for (const m of used) {
    const out = decisionsFromMatch(m);
    rows.push(...out.rows);
    problems.push(...out.problems);
}
const summary = {
    builtAt: new Date().toISOString(),
    files: files.map(f => ({ person: f.person, file: f.path.split('/').pop() })),
    matchesRead: matches.length, duplicates, matchesUsed: used.length, problems,
    ...summarize(rows, { sims: SIMS }),
};

const outDir = join(DATA_DIR, 'derived');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'decisions.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));

if (argv.includes('--json')) { console.log(JSON.stringify(summary, null, 2)); process.exit(0); }

// ── Report ──────────────────────────────────────────────────────────────────
const pct = (x) => (Number.isFinite(x) ? `${(100 * x).toFixed(0)}%` : '—');
const num = (x) => (Number.isFinite(x) ? `${x >= 0 ? '+' : ''}${x.toFixed(2)}` : '—');
const pad = (rows) => {
    const w = rows[0].map((_, i) => Math.max(...rows.map(r => String(r[i]).length)));
    for (const r of rows) console.log(r.map((x, i) => String(x).padEnd(w[i])).join('  '));
};

console.log(`Human decisions — ${DATA_DIR}`);
console.log(`${files.length} file(s), ${matches.length} matches (${duplicates} duplicate(s) skipped), ${used.length} against 3 Master used.`);
console.log(`Wrote derived/decisions.jsonl (${rows.length} rows) and derived/summary.json.`);
if (problems.length) {
    console.log(`\n${problems.length} hand(s) the engine couldn't replay (left out from that move on):`);
    for (const p of problems.slice(0, 10)) console.log(`  ${p.match} hand ${p.hand}${p.move != null ? ` move ${p.move}` : ''}: ${p.error}`);
}

console.log(`\nBy person`);
pad([
    ['', 'Matches', 'Hands', 'Decisions', 'Forced', 'Agree w/ Genín'],
    ...Object.entries(summary.byPerson).map(([k, p]) => [k, p.matches, p.hands, p.decisions, p.forced, `${pct(p.agreement)} of ${p.graded}`]),
    ['All', summary.matches, Object.values(summary.byPerson).reduce((s, p) => s + p.hands, 0), summary.decisions,
        Object.values(summary.byPerson).reduce((s, p) => s + p.forced, 0), ''],
]);

const placeholder = (name) => name === 'holdBack'
    ? `${HOLD_BACK_SHARE * 100}% at 0.4–0.8`
    : `${num(POPULATION[name].mean)} ± ${POPULATION[name].sd}`;
console.log(`\nHabits (decisions with a choice). People = how often the person made the habit's move when it`);
console.log(`applied; Genín = how often his pick was it. Strength = persona w estimated from the two (HUMAN_DATA.md §4).`);
pad([
    ['Habit', 'Seen', 'People', '95%', 'Genín', 'Strength', '95%', 'Persona now', 'Enough?'],
    ...Object.entries(summary.habits).map(([name, h]) => [
        name, h.n, pct(h.px), `${pct(h.pxLo)}–${pct(h.pxHi)}`, pct(h.q),
        num(h.w), `${num(h.wLo)} to ${num(h.wHi)}`, placeholder(name),
        h.enough ? 'yes' : `need ~${ENOUGH - h.n} more`,
    ]),
]);
console.log(`\nIntervals: ${SIMS} bootstrap resamples over matches. Per-person rates are in summary.json.`);
