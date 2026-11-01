import { randomUUID } from 'node:crypto';
import { createPatientExtractionSession, validatePatientMessages, ExtractionValidationError } from './extraction.js';

/** Volatile, explicitly scoped case sessions. This is not an authentication,
 * persistence, consent, retention, or clinical deployment implementation. */
export function createCaseSessions({ extractor, ttlMs = 30 * 60 * 1000, now = () => Date.now() } = {}) {
  if (typeof extractor !== 'function' || typeof now !== 'function' || !Number.isInteger(ttlMs) || ttlMs < 1 || ttlMs > 86400000) throw new TypeError('Invalid case session configuration');
  const cases = new Map(), messageOwners = new Map();
  function scope(actor) {
    if (!actor || typeof actor !== 'object' || !['chat_id','user_id'].every(k => typeof actor[k] === 'string' && actor[k].trim() && actor[k].length <= 100)) throw new TypeError('Authenticated user and chat identifiers are required');
    return JSON.stringify([actor.chat_id, actor.user_id]);
  }
  function current(actor, id) {
    const key = scope(actor), c = cases.get(id);
    if (!c || c.scope !== key) throw new ExtractionValidationError('Case unavailable');
    if (now() >= c.expires) { c.session.clear(); cases.delete(id); throw new ExtractionValidationError('Case expired'); }
    return c;
  }
  function prune() {
    const t = now();
    for (const [id,c] of cases) if (t >= c.expires) { c.session.clear(); cases.delete(id); }
    for (const [id,entry] of messageOwners) if (t >= entry.expires) messageOwners.delete(id);
  }
  const api = {
    create(actor) {
      prune(); const s = scope(actor), id = randomUUID();
      cases.set(id, { scope: s, expires: now() + ttlMs, revision: 0, pending: null, resolutions: new Map(), session: createPatientExtractionSession({ extractor }) });
      return { case_id: id, revision: 0, expires_at: new Date(now() + ttlMs).toISOString() };
    },
    stageMessage(actor, id, message, expectedRevision) {
      prune(); const c = current(actor,id);
      if (expectedRevision !== c.revision) throw new ExtractionValidationError('Case revision changed');
      if (c.pending) throw new ExtractionValidationError('Resolve pending change first');
      const [safe] = validatePatientMessages([message]);
      const key = JSON.stringify([c.scope, safe.id]);
      const owner = messageOwners.get(key);
      if (owner && owner.case_id !== id) throw new ExtractionValidationError('Message belongs to another case');
      if (owner) throw new ExtractionValidationError('Duplicate message');
      messageOwners.set(key, { case_id: id, expires: c.expires });
      const token = randomUUID(); c.pending = { kind: 'message', message: safe, token, revision: c.revision };
      return { case_id: id, revision: c.revision, confirmation_token: token, status: 'confirmation_required' };
    },
    confirmMessage(actor, id, token, expectedRevision) {
      const c = current(actor,id), p = c.pending;
      if (!p || p.kind !== 'message' || p.token !== token || expectedRevision !== c.revision || p.revision !== c.revision) throw new ExtractionValidationError('Invalid or stale confirmation');
      c.session.addMessage(p.message); c.pending = null;
      // Reconciliation is an administrative attestation, not a new clinical
      // observation; it must not erase an already confirmed conflict choice.
      if (!['@reconcile reviewed','@reconcile none'].includes(p.message.text)) c.resolutions.clear();
      c.revision++;
      return { case_id: id, revision: c.revision, status: 'confirmed' };
    },
    async stageResolution(actor, id, field, choiceIndex, expectedRevision) {
      if (typeof field !== 'string' || field === 'allergy_status' || !Number.isInteger(choiceIndex) || choiceIndex < 0) throw new ExtractionValidationError('Invalid conflict choice');
      const result = await api.extract(actor, id);
      const c = current(actor, id);
      if (expectedRevision !== c.revision || c.pending) throw new ExtractionValidationError('Case revision changed');
      const conflict = result.conflicts.find(x => x.field === field);
      if (!conflict || choiceIndex >= conflict.values.length) throw new ExtractionValidationError('Invalid conflict choice');
      const token = randomUUID();
      c.pending = { kind: 'resolution', token, revision: c.revision, field, value: structuredClone(conflict.values[choiceIndex]), values: JSON.stringify(conflict.values) };
      return { case_id: id, revision: c.revision, confirmation_token: token, status: 'confirmation_required', field, selected_value: structuredClone(conflict.values[choiceIndex]) };
    },
    confirmResolution(actor, id, token, expectedRevision) {
      const c = current(actor,id), p = c.pending;
      if (!p || p.kind !== 'resolution' || p.token !== token || expectedRevision !== c.revision || p.revision !== c.revision) throw new ExtractionValidationError('Invalid or stale confirmation');
      c.resolutions.set(p.field, { value: structuredClone(p.value), values: p.values });
      c.pending = null; c.revision++;
      return { case_id: id, revision: c.revision, status: 'confirmed' };
    },
    rejectMessage(actor, id, token) {
      const c = current(actor,id);
      if (!c.pending || c.pending.token !== token) throw new ExtractionValidationError('Invalid confirmation');
      c.pending = null;
      return { case_id: id, revision: c.revision, status: 'rejected' };
    },
    async extract(actor, id) {
      const c = current(actor,id);
      if (c.pending) throw new ExtractionValidationError('Confirm or reject pending change before assessment');
      const revision = c.revision;
      const result = await c.session.extract();
      if (current(actor,id) !== c || c.revision !== revision || c.pending) throw new ExtractionValidationError('Case changed; retry extraction');
      const confirmed_conflicts = [];
      result.conflicts = result.conflicts.filter(conflict => {
        const decision = c.resolutions.get(conflict.field);
        if (!decision || decision.values !== JSON.stringify(conflict.values)) return true;
        result.patient[conflict.field] = structuredClone(decision.value);
        confirmed_conflicts.push({ field: conflict.field, value: structuredClone(decision.value), evidence: conflict.evidence });
        return false;
      });
      return { ...result, confirmed_conflicts, case_id: id, case_revision: revision, expires_at: new Date(c.expires).toISOString() };
    },
    close(actor,id) { const c = current(actor,id); c.session.clear(); cases.delete(id); },
  };
  return Object.freeze(api);
}
