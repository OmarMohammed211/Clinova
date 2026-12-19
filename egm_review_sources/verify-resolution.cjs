'use strict';
// Final verification matrix for the resolved Stage 1 design document.
const fs = require('node:fs');
const RESOLVED = fs.readFileSync('C:/Users/Administrator/Desktop/phase-1.5-stage1-actor-assertion-postgres-foundation.md', 'utf8');
const BASELINE = fs.readFileSync('D:/Clinova/docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md', 'utf8');
const lines = t => t.split('\n');
const L = lines(RESOLVED);
const count = (t, s) => t.split(s).length - 1;
const firstLine = (t, s) => { const i = lines(t).findIndex(l => l.includes(s)); return i < 0 ? null : i + 1; };

const MARKERS = [
  ['C-01 bearer-gate', 'requires the same Bearer token as case routes'],
  ['C-01 cap', 'at most two concurrent readiness checks'],
  ['C-01 no-queue', 'before pool acquisition and never queue'],
  ['C-01 not-admission', 'The database connection cap alone is not request admission'],
  ['C-01 failure row', 'no database work is attempted'],
  ['C-01 task6', 'Add Bearer-gated `GET /ready`'],
  ['C-02 table-priv', 'has_table_privilege'],
  ['C-02 seq-priv', 'has_sequence_privilege'],
  ['C-02 secdef-rule', 'security-definer'],
  ['C-02 task14-grants', 'application-object grants through direct, `PUBLIC` and membership paths'],
  ['C-02 verify-DML', 'relation-DML/TRUNCATE'],
  ['C-03 clock', 'Its source is the decoder signing clock'],
  ['C-03 floor', 'Math.floor(Date.now() / 1000)'],
  ['C-03 fixture', 'message date differs from the signing clock'],
  ['C-04 nothing-fin', 'learns nothing finer'],
  ['C-04 only-classes', 'the only publicly observable distinctions'],
  ['C-05 bodyInvalid', 'assertion_body_invalid'],
  ['C-06 substring', 'must not contain the substring `pharmacist`'],
  ['C-06 screen', 'reserved-name screen, not proof'],
  ['C-06 auth-users', 'are email identities in `auth.users`'],
  ['C-07 provenance-row', 'Alternatives rejection provenance'],
  ['C-07 review-row', 'Completed 2026-11-07 as a consolidated five-stage review'],
  ['C-08 bind', 'binds only the workflow-asserted actor and message identity'],
  ['C-08 six-field', 'The selected six-field payload also signs'],
  ['C-09 legacy', 'the designated store for the disconnected legacy clinical'],
  ['C-09 no-write', 'the current safety service writes nothing to the database'],
  ['C-10 no-member', 'not a member of any other role'],
  ['C-10 empty-transitive', 'Transitive membership is empty'],
  ['C-10 operator-stop', 'operator stops and records a decision'],
  ['C-11 normative-5a', 'normative in implementation task 5'],
  ['C-11 normative-5b', 'implementation sequence is normative in task 5'],
  ['C-11 task5-pool', 'Construct one pool with: `max` from `CLINOVA_DB_POOL_MAX`'],
  ['C-12 grammar', 'same grammar as the verified `X-Clinova-Actor-User` header (1\u201320 digits, no leading zero)'],
  ['C-13 duplicate-state', 'duplicates case state into another writable store'],
  ['C-14 new-connections', 'affects new connections only until pooled connections recycle'],
  ['C-15 host-port', 'the allowlist and listener host/port'],
  ['C-16 mismatch', 'none of these is a password credential'],
  ['C-16 token-path', 'PostgREST/Auth token path'],
  ['C-17 relocated', 'replacing backend tests with database-level checks'],
  ['C-19 saveManual', 'saveManualExecutions'],
  ['C-19 saveProgress', 'saveExecutionProgress'],
  ['C-19 blocker-rule', 'an unsupported needed key is a recorded blocker, not a silent skip'],
  ['C-19 persistence-block', 'Persistence block for the manual/progress settings'],
  ['C-20 maxUses3', 'maxUses: 3'],
  ['C-20 two-connections', 'exactly two distinct connections must be created'],
  ['C-20 driver-blocker', 'record a blocker rather than weakening the assertion'],
  ['C-21 const-id', 'REPLACE_ME_ACTOR_ASSERTION_CREDENTIAL_ID'],
  ['C-21 const-name', 'REPLACE_ME_ACTOR_ASSERTION_CREDENTIAL\u2019'],
  ['C-21 label-line', 'actor-assertion-credential-unconfigured'],
  ['C-21 meta-flag', 'unconfiguredActorCredential'],
  ['C-21 shared-constants', 'declared once in `generator.mjs` and imported by `cloud-export.mjs`'],
  ['C-22 shared-static', 'share one static-data object across sequential invocations']
];
const FORBIDDEN = [
  'Rejected by author',
  'Rejected for Stage 1 by author',
  'proves who sent the update',
  'third writable copy',
  'not an HTTP rate limiter',
  'it already stores patient payloads for the n8n clinical workflow',
  'most likely to leak',
  'Add unauthenticated `GET /ready`',
  'runs the injected readiness check under a bounded race'
];
const BOUNDARIES = [
  'Stage 1 must be described as a foundation',
  'bounded in-memory replay guard',
  'never evicts an unexpired entry',
  '10,000',
  'assertion_capacity',
  'There is no unsigned fallback',
  'Clinical recommendations must remain disabled',
  'has not executed that preflight',
  'blocked while the database foundation is unavailable',
  '`pg` as the only new runtime dependency',
  'maxUses` 7500',
  'maxUses: 7500',
  'timingSafeEqual',
  'publication remains a separate approval'.toLowerCase()
];
const CASE_INSENSITIVE_BOUNDARY = 'Publication is a later human gate';

const out = { markers: {}, forbiddenStillPresent: [], removed: [], boundaries: {}, extras: {} };
for (const [id, s] of MARKERS) {
  const n = count(RESOLVED, s);
  out.markers[id] = { count: n, line: n ? firstLine(RESOLVED, s) : null };
}
for (const s of FORBIDDEN) {
  const r = count(RESOLVED, s), b = count(BASELINE, s);
  if (r) out.forbiddenStillPresent.push({ s, r });
  else out['removed'].push({ s, baselineHad: b });
}
out.boundaries.list = [];
for (const s of BOUNDARIES) {
  const n = count(RESOLVED, s);
  if (!n) out.boundaries.list.push('MISSING: ' + s);
}
for (const s of [CASE_INSENSITIVE_BOUNDARY]) {
  const re = new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  if (!re.test(RESOLVED)) out.boundaries.list.push('MISSING(case-insensitive): ' + s);
}
out.boundaries.ok = out.boundaries.list.length === 0;
out.extras.burst = count(RESOLVED, 'burst');
out.extras.slowDatabase = count(RESOLVED, 'slow-database');
out.extras.bodyInvalidCount = count(RESOLVED, 'assertion_body_invalid');
out.extras.lineCount = L.length;
console.log(JSON.stringify(out, null, 1));
