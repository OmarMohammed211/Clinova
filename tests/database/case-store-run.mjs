// Runs the case_store suites, each on its own throwaway server, and writes one result per
// design test ID. `--broken` instead proves that every test family can fail.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from 'node:test';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SUITES = ['live', 'concurrency', 'faults'];
const MIGRATION = 'supabase/migrations/20261229000300_case_store.sql', CLIENT = 'src/db/postgres.js', FLOW = 'tests/database/case-store-flow.mjs';
const DESIGN = 'docs/designs/phase-1.5-stage2-persistent-case-storage-rev9.md';

const LATER = {
  G4: ['N01', 'N02', 'N03', 'N04', 'N05'],
  G5: ['D01', 'F05', 'H01', 'H02', 'U01', 'U02', 'U03', 'U04', 'U05', 'U06', 'V06'],
  G6: ['F07', 'P08', 'P09', 'P10', 'P14', 'P15'],
  G7: ['A01', 'A02', 'A03', 'A04', 'A05'],
};
const STAND_IN = 'Uses the test-only flow; repeat with the real repository at G5';
const NOTES = {
  P11: 'Existing readiness check only; repeat with the G6 check', D02: 'Database side only; the request signal and providers are G5',
  F02: `${STAND_IN}. The public service_unavailable answer is G5`, F03: `${STAND_IN}. The public answer is G5`, F04: `${STAND_IN}. The alert is G5`,
};
const note = id => NOTES[id] ?? (/^([CV]|F0|I09|R08)/.test(id) ? STAND_IN : undefined);
const idsOf = name => (/^S2-T-((?:[A-Z]\d\d ?)+):/.exec(name)?.[1] ?? '').trim().split(' ').filter(Boolean);

async function suites(root, names) {
  const results = [];
  const stream = run({ files: names.map(n => join(root, `tests/database/case-store-${n}.mjs`)), concurrency: names.length });
  for (const type of ['test:pass', 'test:fail']) stream.on(type, t => {
    if (t.nesting === 0 && !/\.mjs$/.test(t.name)) results.push({ name: t.name, ok: type === 'test:pass' && !t.details?.error, todo: t.todo, why: t.details?.error?.cause?.message ?? t.details?.error?.message });
    else if (type === 'test:fail') results.push({ name: t.name, ok: false, why: t.details?.error?.message });
  });
  await new Promise((ok, no) => { stream.on('end', ok); stream.on('error', no); stream.resume(); });
  return results;
}

async function report() {
  const tests = await suites(ROOT, SUITES), ids = {};
  const known = [...new Set(readFileSync(join(ROOT, DESIGN), 'utf8').match(/^\| S2-T-[A-Z]\d\d/gm))].map(s => s.slice(-3)).sort();
  for (const t of tests) for (const id of idsOf(t.name)) {
    const result = t.todo !== undefined ? (t.ok ? 'gap closed' : 'known gap') : t.ok ? 'pass' : 'FAIL';
    const rank = ['pass', 'gap closed', 'known gap', 'FAIL'];
    if (!ids[id] || rank.indexOf(result) > rank.indexOf(ids[id].result)) ids[id] = { result, note: result === 'known gap' ? t.todo : note(id) };
  }
  for (const [gate, list] of Object.entries(LATER)) for (const id of list) { assert.ok(!ids[id], `${id} is listed as later but ran`); ids[id] = { result: 'not yet', note: `Needs code from ${gate}` }; }
  assert.deepEqual(Object.keys(ids).sort(), known, 'every design test ID must be run or listed as later');

  const count = r => Object.values(ids).filter(v => v.result === r).length;
  const summary = { design_ids: known.length, pass: count('pass'), known_gap: count('known gap'), not_yet: count('not yet'), fail: count('FAIL') };
  for (const t of tests) if (!t.ok) console.log(`${t.todo !== undefined ? 'KNOWN GAP' : 'FAIL'}  ${t.name}\n           ${t.todo ?? t.why}`);
  console.log(`${tests.filter(t => t.ok).length} of ${tests.length} tests passed; ${tests.filter(t => !t.ok && t.todo !== undefined).length} known gaps`, summary);
  const closed = tests.filter(t => t.ok && t.todo !== undefined);
  for (const t of closed) console.log(`GAP CLOSED: remove the todo mark from "${t.name}"`);
  if (process.env.G3_EVIDENCE) {
    mkdirSync(process.env.G3_EVIDENCE, { recursive: true });
    const sha = f => createHash('sha256').update(readFileSync(join(ROOT, f), 'utf8').replace(/\r\n/g, '\n')).digest('hex');
    const body = { postgresql: readFileSync(join(ROOT, 'docs/evidence/g2/catalog.txt'), 'utf8').match(/PostgreSQL [\d.]+/)[0], seed: 20261229, sha256: { [MIGRATION]: sha(MIGRATION), [DESIGN]: sha(DESIGN) }, summary,
      ids: Object.fromEntries(known.map(id => [`S2-T-${id}`, ids[id]])), tests: tests.map(({ name, ok, todo }) => ({ name, result: ok ? 'pass' : todo !== undefined ? 'known gap' : 'FAIL' })) };
    writeFileSync(join(process.env.G3_EVIDENCE, 'results.json'), JSON.stringify(body, null, 2) + '\n');
  }
  return tests.length > 0 && !closed.length && tests.every(t => t.ok || t.todo !== undefined);
}

// One deliberate fault per line: family, suite, file, the exact text, and its broken replacement.
const FAULTS = [
  ['I', 'live', MIGRATION, ' deferrable initially deferred', ''],
  ['P', 'live', MIGRATION, 'extraction_log_revision, updated_at) on', 'extraction_log_revision, updated_at, expires_at) on'],
  ['R', 'live', MIGRATION, "interval '30 days' then", "interval '3 days' then"],
  ['H', 'live', MIGRATION, 'reset role;', 'grant usage on schema case_store to public;\nreset role;'],
  ['C', 'concurrency', MIGRATION, '  unique (actor_key, telegram_message_id),\n', ''],
  ['V', 'concurrency', FLOW, 'set revision = revision + 1, pending_kind = null, pending_revision = null, pending_payload = null,\n  pending_created_at', 'set pending_kind = null, pending_revision = null, pending_payload = null,\n  pending_created_at'],
  ['F', 'faults', CLIENT, "for (const op of outstanding) op.cancel('database_closed');", ''],
  ['D', 'faults', CLIENT, "timers.setTimeout(() => cancel('database_timeout'), ms)", "timers.setTimeout(() => cancel('database_timeout'), ms + 60000)"],
];

async function broken() {
  const base = mkdtempSync(join(tmpdir(), 'clinova-broken-')), rows = [];
  try {
    const one = async ([family, suite, file, from, to], i) => {
      const copy = join(base, String(i));
      for (const d of ['src', 'db', 'tests/database', 'supabase/migrations']) cpSync(join(ROOT, d), join(copy, d), { recursive: true });
      cpSync(join(ROOT, 'package.json'), join(copy, 'package.json'));
      for (const d of readdirSync(join(ROOT, 'node_modules')).filter(d => /^(pg|pg-.+|pgpass|postgres-.+|split2|xtend)$/.test(d))) cpSync(join(ROOT, 'node_modules', d), join(copy, 'node_modules', d), { recursive: true });
      const text = readFileSync(join(copy, file), 'utf8').replace(/\r\n/g, '\n');
      assert.equal(text.split(from).length, 2, `${family}: the fault must match exactly once in ${file}`);
      writeFileSync(join(copy, file), text.replace(from, to));
      const caught = (await suites(copy, [suite])).filter(t => !t.ok && t.todo === undefined).flatMap(t => idsOf(t.name)).filter(id => id[0] === family);
      rows.push({ family, file, removed_or_changed: from.trim().split('\n')[0], caught_by: [...new Set(caught)].map(id => `S2-T-${id}`) });
    };
    // Four servers at a time.
    const queue = FAULTS.map((f, i) => () => one(f, i));
    await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await queue.shift()(); }));
  } finally { rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
  rows.sort((a, b) => a.family < b.family ? -1 : 1);
  for (const r of rows) console.log(`${r.caught_by.length ? 'CAUGHT' : 'MISSED'}  ${r.family}  ${r.caught_by.join(' ') || '-'}   (${r.removed_or_changed})`);
  if (process.env.G3_EVIDENCE) { mkdirSync(process.env.G3_EVIDENCE, { recursive: true }); writeFileSync(join(process.env.G3_EVIDENCE, 'broken-builds.json'), JSON.stringify(rows, null, 2) + '\n'); }
  return rows.length === FAULTS.length && rows.every(r => r.caught_by.length);
}

process.exitCode = await (process.argv.includes('--broken') ? broken() : report()) ? 0 : 1;
