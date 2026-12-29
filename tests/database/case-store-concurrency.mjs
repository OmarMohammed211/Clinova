// Two-connection tests for case_store (design 13.6), plus retention and invariants that need whole flows.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { A, B, SEED, asActor, admin, backdate, connect, counts, full, one, openAs, operator, purge, random, run, sleep, startCaseStore, stopServer, waitsFor } from './case-store-harness.mjs';
import { caseCommand, createCase } from './case-store-flow.mjs';

let a, b, update = 100;
before(async () => { await startCaseStore(); a = await connect(); b = await connect(); });
after(stopServer);

const send = (e, c = a) => asActor(e.actor ?? A, q => (e.command === 'new' ? createCase : caseCommand)(q, { actor: A, update: ++update, ...e }), c);
const fresh = async () => (await send({ command: 'new' })).case_id;
const staged = async (kind = 'observation', message = String(++update)) => {
  const id = await fresh();
  assert.equal((await send({ command: 'stage', id, revision: 0, kind, message, text: 'synthetic' })).status, 'confirmation_required');
  return id;
};
// `first` runs on connection a and holds; `second` arrives on b and must wait; then a ends.
async function race(first, second, { end = 'commit', actor = A, meanwhile } = {}) {
  await openAs(a, actor);
  let one_;
  try { one_ = await first(run(a)); } catch (cause) { await a.query('rollback'); throw cause; }
  const two = asActor(actor, second, b);
  two.catch(() => {});
  try { await waitsFor(b, a); await meanwhile?.(); } finally { await a.query(end); }
  return [one_, await two];
}
const cmd = e => { const full_ = { actor: A, update: ++update, ...e }; return q => (e.command === 'new' ? createCase : caseCommand)(q, full_); };
const messages = id => one('select count(*)::int as n from case_store.case_messages where case_id = $1', [id]).then(r => r.n);
// The denial window is one minute; do not start a count that could cross into the next one.
const sameMinute = async () => { const { s } = await one('select 60 - extract(second from clock_timestamp())::float8 as s'); if (s < 3) await sleep(s * 1000 + 50); };

test('S2-T-C01: a duplicate waits, then returns the recorded outcome and applies nothing', async () => {
  const id = await staged();
  const confirm = cmd({ command: 'confirm', id, revision: 0, kind: 'observation' });
  const [x, y] = await race(confirm, confirm);
  assert.equal(x.status, 'change_confirmed');
  assert.deepEqual(y, x);
  assert.deepEqual([(await full(id)).revision, await messages(id)], [1, 1]);
  const create = cmd({ command: 'new' }); // no case to lock here, so the wait is on the receipt key itself
  const start = await counts(), [p, r] = await race(create, create);
  assert.deepEqual(r, p);
  assert.equal((await counts()).cases, start.cases + 1);
});

test('S2-T-C02: when the first attempt rolls back, the waiting duplicate creates its own case', async () => {
  const create = cmd({ command: 'new' });
  const [x, y] = await race(create, create, { end: 'rollback' });
  assert.notEqual(x.case_id, y.case_id);
  assert.equal(await full(x.case_id), undefined);
  assert.equal((await full(y.case_id)).revision, 0);
});

test('S2-T-C03: expiry is decided after the lock is held, not when the request began', async () => {
  const id = await fresh();
  await admin.query("update case_store.cases set expires_at = clock_timestamp() + interval '700 milliseconds' where case_id = $1", [id]);
  let early;
  const [, y] = await race(q => q('select 1 from case_store.cases where case_id = $1 for update', [id]), async q => {
    // The same check inside the locking statement reads the clock before the wait.
    early = (await q('select expires_at <= clock_timestamp() as expired from case_store.cases where case_id = $1 for update', [id])).rows[0].expired;
    return caseCommand(q, { actor: A, update: ++update, command: 'stage', id, revision: 0, kind: 'observation', message: '1', text: 'x' });
  }, { meanwhile: () => sleep(900) });
  assert.equal(y.status, 'case_expired');
  assert.equal(early, false, 'a check inside the locking statement would have missed the expiry');
  const c = await full(id);
  assert.deepEqual([c.revision, c.pending_kind], [0, null]);
});

test('S2-T-C04: two confirmations of one revision apply once', async () => {
  const id = await staged(), e = { command: 'confirm', id, revision: 0, kind: 'observation' };
  const [x, y] = await race(cmd(e), cmd(e));
  assert.deepEqual([x.status, y.status], ['change_confirmed', 'invalid_input']);
  assert.deepEqual([(await full(id)).revision, await messages(id)], [1, 1]);
  assert.equal((await one("select reason_code from case_store.case_audit where case_id = $1 and outcome = 'rejected'", [id])).reason_code, 'confirmation_stale');
});

test('S2-T-C05: two staged changes at one revision leave exactly one pending', async () => {
  const id = await fresh();
  const [x, y] = await race(...['701', '702'].map(message => cmd({ command: 'stage', id, revision: 0, kind: 'observation', message, text: message })));
  assert.deepEqual([x.status, y.status], ['confirmation_required', 'invalid_input']);
  assert.equal((await full(id)).pending_payload.message, '701');
  assert.equal((await one("select reason_code from case_store.case_audit where case_id = $1 and outcome = 'rejected'", [id])).reason_code, 'pending_operation_exists');
});

test('S2-T-C06: one Telegram message confirmed into two cases is accepted once', async () => {
  const ids = [await staged('observation', '800'), await staged('observation', '800')];
  const [x, y] = await race(...ids.map(id => cmd({ command: 'confirm', id, revision: 0, kind: 'observation' })));
  assert.deepEqual([x.status, y.status], ['change_confirmed', 'invalid_input']);
  assert.deepEqual([await messages(ids[0]), await messages(ids[1])], [1, 0]);
  assert.equal((await full(ids[1])).revision, 0);
  assert.equal((await one("select reason_code from case_store.case_audit where case_id = $1 and outcome = 'rejected'", [ids[1]])).reason_code, 'duplicate_message');
});

test('S2-T-C07: eleven parallel denials are counted exactly, with one boundary record', async () => {
  const id = await fresh(), many = await Promise.all(Array.from({ length: 11 }, () => connect()));
  await sameMinute();
  const out = await Promise.all(many.map(c => send({ actor: B, command: 'cancel', id, revision: 0 }, c)));
  assert.deepEqual(out.map(r => r.status).sort(), [...Array(10).fill('invalid_input'), 'rate_limited']);
  assert.equal((await one('select sum(denials)::int as n from case_store.denial_counters where actor_key = $1', [B])).n, 11);
  assert.equal((await one("select count(*)::int as n from case_store.case_audit where reason_code = 'denial_rate_limited'")).n, 1);
  await send({ actor: B, command: 'cancel', id, revision: 0 });
  assert.equal((await one("select count(*)::int as n from case_store.case_audit where actor_key = $1 and change_kind = 'ownership_denied'", [B])).n, 11, 'the twelfth adds no record');
});

test('S2-T-C08: the purge skips a locked case and takes it on the next pass', async () => {
  const id = await staged();
  await backdate(id, '40 days');
  await openAs(a, A);
  await a.query('select 1 from case_store.cases where case_id = $1 for update', [id]);
  assert.equal((await purge()).deleted_cases, 0);
  await a.query('rollback');
  assert.ok(await full(id));
  assert.equal((await purge()).deleted_cases, 1);
});

test('S2-T-C09 R08: a request waiting behind the purge, and a later replay, are denied like an unknown case', async () => {
  const event = { command: 'stage', actor: A, update: ++update, revision: 0, kind: 'observation', message: '900', text: 'x' };
  event.id = await fresh();
  await send(event);
  await backdate(event.id, '40 days');
  await sameMinute();
  await operator.query('begin; set local role clinova_purge');
  assert.equal((await operator.query("select * from case_store.purge_expired(now() - interval '30 days')")).rows[0].deleted_cases, 1);
  const waiting = send({ command: 'cancel', id: event.id, revision: 0 }, b);
  try { await waitsFor(b, operator); } finally { await operator.query('commit'); }
  const unknown = await send({ command: 'cancel', id: '00000000-0000-4000-8000-000000000000', revision: 0 });
  assert.deepEqual([await waiting, await send(event)], [unknown, unknown]);
  assert.deepEqual(unknown, { status: 'invalid_input' });
  assert.equal((await one('select count(*)::int as n from case_store.case_events where case_id = $1 or update_id = $2', [event.id, event.update])).n, 0);
  assert.equal((await one('select sum(denials)::int as n from case_store.denial_counters where actor_key = $1', [A])).n, 3);
});

test('S2-T-C11: a cancel racing a confirmation has one winner, in both orders', async () => {
  const kinds = ['cancel', 'confirm'], done = { cancel: 'change_cancelled', confirm: 'change_confirmed' };
  for (const order of [kinds, [...kinds].reverse(), ['cancel', 'cancel']]) {
    const id = await staged();
    const [x, y] = await race(...order.map(command => cmd({ command, id, revision: 0, kind: command === 'confirm' ? 'observation' : undefined })));
    assert.deepEqual([x.status, y.status], [done[order[0]], 'invalid_input'], order.join());
    assert.deepEqual([(await full(id)).revision, await messages(id)], [1, order[0] === 'confirm' ? 1 : 0]);
  }
});

test('S2-T-C12: a repeated cancel returns its first answer and never touches a newer change', async () => {
  const id = await staged(), e = { command: 'cancel', id, revision: 0, update: ++update };
  const [x, y] = await race(cmd(e), cmd(e));
  assert.equal(x.status, 'change_cancelled');
  assert.deepEqual([y, await send(e)], [x, x]);
  await send({ command: 'stage', id, revision: 1, kind: 'product', message: '950', text: 'newer' });
  assert.deepEqual(await send(e), x);
  const c = await full(id);
  assert.deepEqual([c.revision, c.pending_kind, c.pending_payload.text], [1, 'product', 'newer']);
  assert.equal((await send({ command: 'confirm', id, revision: 0, kind: 'observation' })).status, 'invalid_input');
  assert.equal((await one("select count(*)::int as n from case_store.case_audit where case_id = $1 and change_kind = 'pending_cancelled'", [id])).n, 1);
});

test('S2-T-V01 V02 V03 V04 V05: 400 random commands keep every rule', async () => {
  const next = random(), pick = list => list[Math.floor(next() * list.length)];
  const cases = [], seen = new Map(), applied = {}, sent = [], start = await one("select coalesce(max(audit_id), 0)::bigint as id from case_store.case_audit");
  for (const actor of ['3001', '3002']) for (let i = 0; i < 2; i++) cases.push({ actor, id: (await send({ actor, command: 'new' })).case_id });
  for (let i = 0; i < 400; i++) {
    const target = pick(cases), now = await full(target.id);
    // Mostly sensible commands, with stale revisions, wrong kinds, reused messages, other people's cases and replays mixed in.
    const e = next() < 0.12 && sent.length ? pick(sent) : {
      actor: next() < 0.03 ? pick(['3001', '3002']) : target.actor, id: target.id, update: ++update,
      command: pick(now.pending_kind ? ['confirm', 'confirm', 'cancel', 'stage'] : ['stage', 'stage', 'stage', 'confirm', 'cancel']),
      revision: now.revision - (next() < 0.1 && now.revision ? 1 : 0),
      kind: now.pending_kind && next() < 0.9 ? now.pending_kind : pick(['observation', 'product', 'reconciliation', 'resolution']),
      message: String(5000 + Math.floor(next() * 200)), text: 'synthetic',
    };
    const replay = sent.includes(e), out = await send(e);
    sent.push(e);
    if (!replay && out.case_id) assert.equal(out.revision, (await full(target.id)).revision, `seed ${SEED}, step ${i}: the answer must state the stored revision`);
    if (!replay && ['change_confirmed', 'change_cancelled', 'confirmation_required'].includes(out.status)) applied[out.status] = (applied[out.status] ?? 0) + 1;
    for (const { id } of cases) {
      const c = await full(id), before_ = seen.get(id) ?? { revision: 0, log_revision: 0 };
      assert.ok(c.revision >= before_.revision && c.log_revision >= before_.log_revision && c.log_revision <= c.revision, `seed ${SEED}, step ${i}`);
      const set = ['pending_kind', 'pending_revision', 'pending_payload', 'pending_created_at'].filter(k => c[k] !== null).length;
      assert.ok(set === 0 || set === 4, `seed ${SEED}, step ${i}`);
      seen.set(id, c);
    }
  }
  assert.ok(applied.change_confirmed > 40 && applied.change_cancelled > 10, `the run must reach every outcome: ${JSON.stringify(applied)}`);
  for (const { id } of cases) {
    const m = await one('select count(*)::int as n, coalesce(min(message_seq), 1) as low, coalesce(max(message_seq), 0) as high, count(distinct message_seq)::int as d from case_store.case_messages where case_id = $1', [id]);
    assert.deepEqual([m.low, m.high, m.d], [1, m.n, m.n]);
    assert.equal(m.n, seen.get(id).log_revision);
  }
  assert.equal((await one('select count(*)::int as n from case_store.case_events where completed_at is null')).n, 0);
  const recorded = async (...kinds) => (await one("select count(*)::int as n from case_store.case_audit where audit_id > $1 and outcome = 'applied' and change_kind = any($2)", [start.id, kinds])).n;
  assert.deepEqual({ change_confirmed: await recorded('message_confirmed', 'product_updated', 'reconciliation_confirmed', 'resolution_confirmed'),
    change_cancelled: await recorded('pending_cancelled'), confirmation_required: await recorded('message_staged', 'resolution_staged') }, applied);
  // Each applied event has exactly one audit row.
  assert.equal((await one(`select count(*)::int as n from (select 1 from case_store.case_audit where audit_id > $1 and outcome = 'applied' group by actor_key, update_id having count(*) > 1) d`, [start.id])).n, 0);
});

test('S2-T-R09: overdue clean-up is detectable', async () => {
  const overdue = () => one(`select not exists (select 1 from case_store.retention_runs where outcome = 'completed' and completed_at > now() - interval '25 hours') as no_run,
    exists (select 1 from case_store.cases where expires_at < now() - interval '31 days') as old_case`);
  assert.deepEqual(await overdue(), { no_run: false, old_case: false });
  await admin.query("update case_store.retention_runs set completed_at = completed_at - interval '26 hours', started_at = started_at - interval '26 hours'");
  await backdate(await fresh(), '32 days');
  assert.deepEqual(await overdue(), { no_run: true, old_case: true });
  await purge();
  assert.deepEqual(await overdue(), { no_run: false, old_case: false });
});

const fill = (actor, n) => admin.query("insert into case_store.cases (actor_key, expires_at) select $1, now() + interval '30 minutes' from generate_series(1, $2::int)", [actor, n]);

test('S2-T-C10: two new cases near the limit reach 21 at most', async () => {
  await fill('4001', 19);
  await openAs(a, '4001'); await openAs(b, '4001');
  const both = await Promise.all([a, b].map(c => createCase(run(c), { actor: '4001', update: ++update })));
  await Promise.all([a.query('commit'), b.query('commit')]);
  assert.deepEqual(both.map(r => r.status), ['case_created', 'case_created']);
  assert.equal((await one("select count(*)::int as n from case_store.cases where actor_key = '4001'")).n, 21, 'the observed overshoot is one');
});

test('S2-T-I09: the 21st case is refused without a receipt, and repeats stay correct', async () => {
  await fill('4002', 19);
  const twentieth = { actor: '4002', command: 'new', update: ++update }, over = { actor: '4002', command: 'new', update: ++update };
  const created = await send(twentieth);
  assert.equal(created.status, 'case_created');
  assert.deepEqual(await send(twentieth), created, 'a repeat of the 20th returns that case, although the actor is now at the limit');
  assert.deepEqual(await send({ ...twentieth, text: 'different' }), { status: 'event_conflict' });
  assert.deepEqual(await send(over), { status: 'invalid_input' });
  assert.deepEqual(await send(over), { status: 'invalid_input' });
  assert.deepEqual(await one("select (select count(*)::int from case_store.cases where actor_key = '4002') as cases, (select count(*)::int from case_store.case_events where actor_key = '4002') as receipts"), { cases: 20, receipts: 1 });
  assert.deepEqual((await admin.query("select case_id, revision_after, reason_code from case_store.case_audit where actor_key = '4002' and outcome = 'rejected'")).rows,
    Array(2).fill({ case_id: null, revision_after: null, reason_code: 'case_limit_reached' }));
  await backdate(created.case_id, '1 minute');
  assert.equal((await send(over)).status, 'case_created', 'with room again, the same message may create a case');
});

test('S2-T-I09: a duplicate that waits for the 20th case returns that case', async () => {
  await fill('4003', 19);
  const create = cmd({ actor: '4003', command: 'new' });
  const [x, y] = await race(create, create, { actor: '4003' });
  assert.equal(x.status, 'case_created');
  assert.deepEqual(y, x);
  assert.equal((await one("select count(*)::int as n from case_store.cases where actor_key = '4003'")).n, 20);
});
