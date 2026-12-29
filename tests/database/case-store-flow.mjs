// Test-only stand-in for the G5 repository: the design's literal statements (7.2 to 7.5)
// and the order it runs them in. G5 replaces the flows below; it is not service code.
// A flow runs inside an open transaction and leaves COMMIT to the caller, so a test can
// hold one connection still while another arrives.
import { createHash, randomBytes, randomUUID } from 'node:crypto';

export const newCase = (q, actor, id = randomUUID(), ttl = 1800) =>
  q('insert into case_store.cases (case_id, actor_key, expires_at) values ($1, $2, now() + make_interval(secs => $3)) returning case_id, revision', [id, actor, ttl]).then(r => r.rows[0]);
export const claim = (q, actor, update, id, message = null, digest = randomBytes(32)) => q(`insert into case_store.case_events
  (actor_key, update_id, update_kind, telegram_message_id, request_digest, case_id) values ($1, $2, $3, $4, $5, $6)
  on conflict (actor_key, update_id) do nothing returning actor_key`, [actor, update, 'message', message, digest, id]);
export const lock = (q, id) => q(`select case_id, revision, log_revision, expires_at, pending_kind, pending_revision, pending_payload, pending_created_at,
  resolutions, reconciled_revision, product, extraction_log_revision from case_store.cases where case_id = $1 for update`, [id]).then(r => r.rows[0]);
export const stage = (q, id, revision, kind, payload) => q(`update case_store.cases set pending_kind = $3, pending_revision = revision, pending_payload = $4::jsonb,
  pending_created_at = now(), updated_at = now() where case_id = $1 and revision = $2 and pending_kind is null and expires_at > clock_timestamp() returning revision`, [id, revision, kind, payload]);
export const confirm = (q, id, revision, kind, actor, message, body, resolutions = {}) => q(`with applied as (
  update case_store.cases set revision = revision + 1, log_revision = log_revision + 1, pending_kind = null, pending_revision = null, pending_payload = null,
    pending_created_at = null, resolutions = $6::jsonb, reconciled_revision = case when $7::boolean then revision + 1 else null end, product = $8::jsonb, updated_at = now()
   where case_id = $1 and revision = $2 and pending_kind = $3 and pending_revision = $2 and expires_at > clock_timestamp() returning revision, log_revision)
  insert into case_store.case_messages (case_id, actor_key, message_seq, telegram_message_id, body, confirmed_revision)
  select $1, $4, log_revision, $5, $9, revision from applied returning message_row_id`, [id, revision, kind, actor, message, JSON.stringify(resolutions), kind === 'reconciliation', '{}', body]);
export const cancel = (q, id, revision) => q(`update case_store.cases set revision = revision + 1, pending_kind = null, pending_revision = null, pending_payload = null,
  pending_created_at = null, updated_at = now() where case_id = $1 and revision = $2 and pending_kind is not null and pending_revision = $2
  and expires_at > clock_timestamp() returning revision`, [id, revision]);
export const audit = (q, actor, id, update, before_, after_, kind, outcome, reason = null) => q(`insert into case_store.case_audit
  (case_id, update_id, actor_key, revision_before, revision_after, change_kind, outcome, reason_code, retain_until)
  values ($1, $2, $3, $4, $5, $6, $7, $8, now() + interval '31 days')`, [id, update, actor, before_, after_, kind, outcome, reason]);
export const complete = (q, actor, update, status, payload, revision) => q(`update case_store.case_events set outcome_status = $3, outcome_payload = $4::jsonb,
  resulting_revision = $5, completed_at = now() where actor_key = $1 and update_id = $2 and completed_at is null`, [actor, update, status, JSON.stringify(payload), revision]);

const digestOf = e => createHash('sha256').update(JSON.stringify([e.actor, e.update, e.command, e.id ?? null, e.revision ?? null, e.kind ?? null, e.message ?? null, e.text ?? null])).digest();
const auditKinds = { observation: ['message_staged', 'message_confirmed'], product: ['message_staged', 'product_updated'],
  reconciliation: ['message_staged', 'reconciliation_confirmed'], resolution: ['resolution_staged', 'resolution_confirmed'], medications_reset: ['message_staged', 'message_confirmed'] };

async function finish(q, e, id, revision, payload, kind, outcome, reason = null, after = revision) {
  await audit(q, e.actor, id, e.update, revision, after, kind, outcome, reason);
  const { rowCount } = await complete(q, e.actor, e.update, payload.status, payload, after);
  if (rowCount !== 1) throw new Error('receipt invariant');
  return payload;
}
async function recorded(q, e, id, revision) {
  const { rows: [r] } = await q('select request_digest, outcome_status, outcome_payload, resulting_revision, completed_at from case_store.case_events where actor_key = $1 and update_id = $2', [e.actor, e.update]);
  if (!r?.completed_at) throw new Error('receipt invariant');
  if (r.request_digest.equals(digestOf(e))) return r.outcome_payload;
  await audit(q, e.actor, id, e.update, revision, revision, 'event_conflict', 'conflict', 'digest_mismatch');
  return { status: 'event_conflict' };
}
async function deny(q, e) {
  const { rows: [{ denials }] } = await q(`insert into case_store.denial_counters as c (actor_key, window_start, denials)
    values ($1, date_bin('1 minute', clock_timestamp(), timestamptz 'epoch'), 1)
    on conflict (actor_key, window_start) do update set denials = c.denials + 1 returning denials`, [e.actor]);
  if (denials <= 11) await audit(q, e.actor, null, e.update, null, null, 'ownership_denied', 'denied', denials <= 10 ? 'case_unavailable' : 'denial_rate_limited');
  return { status: denials <= 10 ? 'invalid_input' : 'rate_limited' };
}

/** e: { actor, update, command: 'stage' | 'confirm' | 'cancel', id, revision, kind, message, text } */
export async function caseCommand(q, e) {
  const row = await lock(q, e.id);
  if (!row) return deny(q, e);
  if ((await claim(q, e.actor, e.update, e.id, e.message, digestOf(e))).rowCount === 0) return recorded(q, e, e.id, row.revision);
  // A separate statement: the clock must be read after the lock is held.
  const state = async () => (await q('select expires_at <= clock_timestamp() as expired, revision, pending_kind from case_store.cases where case_id = $1', [e.id])).rows[0];
  const expired = () => finish(q, e, e.id, row.revision, { status: 'case_expired' }, 'expiry_refused', 'expired', 'case_expired');
  if ((await state()).expired) return expired();
  const kinds = auditKinds[e.command === 'stage' ? e.kind : row.pending_kind ?? e.kind] ?? auditKinds.observation;
  const kind = e.command === 'cancel' ? 'pending_cancelled' : kinds[e.command === 'stage' ? 0 : 1];
  const reject = reason => finish(q, e, e.id, row.revision, { status: 'invalid_input' }, kind, 'rejected', reason);

  await q('savepoint s2_mutation');
  let changed;
  if (e.command === 'stage') {
    if (e.message && (await q('select 1 from case_store.case_messages where actor_key = $1 and telegram_message_id = $2', [e.actor, e.message])).rowCount) return reject('duplicate_message');
    changed = await stage(q, e.id, e.revision, e.kind, JSON.stringify({ message: e.message, text: e.text }));
  } else if (e.command === 'cancel') {
    changed = await cancel(q, e.id, e.revision);
  } else if (e.kind === 'resolution') {
    changed = await q(`update case_store.cases set revision = revision + 1, pending_kind = null, pending_revision = null, pending_payload = null, pending_created_at = null,
      resolutions = jsonb_set(resolutions, array['synthetic'], '1'::jsonb, true), reconciled_revision = null, updated_at = now()
      where case_id = $1 and revision = $2 and pending_kind = 'resolution' and pending_revision = $2 and expires_at > clock_timestamp() returning revision`, [e.id, e.revision]);
  } else {
    try {
      changed = await confirm(q, e.id, e.revision, e.kind, e.actor, row.pending_payload?.message, row.pending_payload?.text, e.kind === 'reconciliation' ? row.resolutions : {});
    } catch (cause) {
      if (cause.code !== '23505' || cause.constraint !== 'case_messages_actor_key_telegram_message_id_key') throw cause;
      await q('rollback to savepoint s2_mutation');
      return reject('duplicate_message');
    }
  }
  if (changed.rowCount === 0) {
    const now = await state();
    if (now.expired) return expired();
    if (e.command === 'stage') return reject(now.pending_kind ? 'pending_operation_exists' : 'revision_mismatch');
    if (e.command === 'cancel') return reject(now.revision === e.revision ? 'no_pending_operation' : 'revision_mismatch');
    return reject('confirmation_stale');
  }
  if (e.command === 'stage') return finish(q, e, e.id, row.revision, { status: 'confirmation_required', case_id: e.id, revision: row.revision, kind: e.kind }, kind, 'applied');
  const status = e.command === 'cancel' ? 'change_cancelled' : 'change_confirmed';
  return finish(q, e, e.id, row.revision, { status, case_id: e.id, revision: row.revision + 1, kind: row.pending_kind }, kind, 'applied', null, row.revision + 1);
}

/** e: { actor, update, ttl } */
export async function createCase(q, { ttl = 1800, ...rest }) {
  const e = { ...rest, command: 'case_new' }, id = randomUUID();
  // Count before the claim: a refusal has no case, so it can have no receipt.
  const { rows: [{ live }] } = await q('select count(*)::int as live from case_store.cases where actor_key = $1 and expires_at > clock_timestamp()', [e.actor]);
  if (live >= 20) {
    // A repeat of an earlier success still returns that case.
    if ((await q('select 1 from case_store.case_events where actor_key = $1 and update_id = $2', [e.actor, e.update])).rowCount) return recorded(q, e, null, null);
    await audit(q, e.actor, null, e.update, null, null, 'case_created', 'rejected', 'case_limit_reached');
    return { status: 'invalid_input' };
  }
  if ((await claim(q, e.actor, e.update, id, null, digestOf(e))).rowCount === 0) return recorded(q, e, null, null);
  await newCase(q, e.actor, id, ttl);
  return finish(q, e, id, null, { status: 'case_created', case_id: id, revision: 0 }, 'case_created', 'applied', null, 0);
}
