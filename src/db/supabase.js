/** Minimal PostgREST adapter. Auth and clinical authorization are enforced by Supabase.
 * Never use service-role/secret keys. Do not log URLs, request bodies, tokens or errors
 * received from Supabase: they may contain patient data.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DRUG_FIELDS = ['rxcui','generic_name','brand_names','ingredients','routes','dosage_data','preparation_dilution','stability_data','renal_hepatic_adjustment','dialysis_data','contraindications','clinical_notes','source','source_reference','source_url','retrieved_at','version','supersedes_id'];
const INTERACTION_FIELDS = ['drug_a_rxcui','drug_b_rxcui','drug_a_name','drug_b_name','severity','lexi_grade','mechanism','clinical_management','source','source_reference','version'];
const FEEDBACK_FIELDS = ['pharmacist_telegram_id','drug_id','feedback_type','original_data','suggested_changes','pharmacist_comment','source_reference'];
const SOURCE_FIELDS = ['drug_id','source_name','source_identifier','source_version','source_url','raw_content','retrieved_at'];
const QUERY_FIELDS = ['telegram_user_id','patient_case_reference','extracted_patient_data','requested_drugs','calculations','response','source_metadata'];

function fields(data, allowed) {
  if (!data || typeof data !== 'object' || Array.isArray(data) || !Object.keys(data).length) throw new TypeError('A nonempty data object is required');
  for (const key of Object.keys(data)) if (!allowed.includes(key)) throw new TypeError('Unsupported input field');
  return data;
}
function id(value) {
  if (typeof value !== 'string' || !UUID.test(value)) throw new TypeError('A valid UUID is required');
  return value;
}
function jwtPayload(token) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch { return null; }
}

export class SupabaseConflictError extends Error {
  constructor() { super('Draft not found, changed, or is no longer editable'); this.name = 'SupabaseConflictError'; }
}

export class SupabaseRequestError extends Error {
  constructor(status) { super(`Supabase request failed (${status})`); this.name = 'SupabaseRequestError'; this.status = status; }
}

export function createSupabaseClient({ url, publishableKey, accessToken, fetchImpl = globalThis.fetch, timeoutMs = 10000 }) {
  let root;
  try { root = new URL(url); } catch { throw new TypeError('Invalid Supabase URL'); }
  const local = ['localhost','127.0.0.1','[::1]'].includes(root.hostname);
  if ((root.protocol !== 'https:' && !(local && root.protocol === 'http:')) || root.username || root.password || root.search || root.hash || !['','/'].includes(root.pathname)) throw new TypeError('Supabase URL must be an HTTPS origin (HTTP is allowed for local development)');
  if (typeof publishableKey !== 'string' || !publishableKey || publishableKey.startsWith('sb_secret_') || jwtPayload(publishableKey)?.role === 'service_role') throw new TypeError('A publishable or anon key is required, not a service key');
  const identity = typeof accessToken === 'string' ? jwtPayload(accessToken) : null;
  // This is a guardrail only; signature and authorization are verified by Supabase.
  if (!identity || identity.role !== 'authenticated' || typeof identity.sub !== 'string' || !UUID.test(identity.sub)) throw new TypeError('An authenticated user access token is required');
  if (typeof fetchImpl !== 'function' || !Number.isInteger(timeoutMs) || timeoutMs <= 0) throw new TypeError('Invalid client options');

  async function request(path, { method = 'GET', body, query } = {}) {
    const target = new URL(`/rest/v1/${path}`, root);
    if (query) for (const [key, value] of Object.entries(query)) target.searchParams.set(key, value);
    let response;
    try {
      response = await fetchImpl(target, { method, redirect: 'error', signal: AbortSignal.timeout(timeoutMs), headers: {
        apikey: publishableKey, Authorization: `Bearer ${accessToken}`, Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json', Prefer: 'return=representation' }),
      }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    } catch { throw new Error('Supabase request unavailable'); }
    if (!response.ok) throw new SupabaseRequestError(response.status);
    if (response.status === 204 || response.headers?.get('content-length') === '0') return null;
    try {
      const text = await response.text();
      return text ? JSON.parse(text) : null;
    } catch { throw new Error('Invalid Supabase response'); }
  }
  const insert = (table, data, allowed) => request(table, { method: 'POST', body: fields(data, allowed) });
  async function updateDraft(table, recordId, expectedUpdatedAt, data, allowed) {
    if (typeof expectedUpdatedAt !== 'string' || !expectedUpdatedAt) throw new TypeError('Exact draft version is required');
    const rows = await request(table, { method: 'PATCH', query: { id: `eq.${id(recordId)}`, updated_at: `eq.${expectedUpdatedAt}` }, body: fields(data, allowed) });
    if (!Array.isArray(rows) || rows.length !== 1) throw new SupabaseConflictError();
    return rows[0];
  }
  return Object.freeze({
    getDrug: drugId => request('clinical_drugs', { query: { id: `eq.${id(drugId)}`, select: '*' } }),
    listDrugSources: drugId => request('drug_source_records', { query: { drug_id: `eq.${id(drugId)}`, select: '*', order: 'retrieved_at.desc' } }),
    createDrugDraft: data => insert('clinical_drugs', data, DRUG_FIELDS),
    updateDrugDraft: (recordId, expectedUpdatedAt, data) => updateDraft('clinical_drugs', recordId, expectedUpdatedAt, data, DRUG_FIELDS),
    createInteractionDraft: data => insert('drug_interactions', data, INTERACTION_FIELDS),
    updateInteractionDraft: (recordId, expectedUpdatedAt, data) => updateDraft('drug_interactions', recordId, expectedUpdatedAt, data, INTERACTION_FIELDS),
    createFeedback: data => insert('pharmacist_feedback', data, FEEDBACK_FIELDS),
    createSourceRecord: data => insert('drug_source_records', data, SOURCE_FIELDS),
    createClinicalQuery: data => insert('clinical_queries', data, QUERY_FIELDS),
    confirmRecord: ({ entityType, recordId, expectedUpdatedAt, confirmed, reviewNote = null }) => {
      if (!['clinical_drugs','drug_interactions'].includes(entityType) || confirmed !== true || typeof expectedUpdatedAt !== 'string' || !expectedUpdatedAt || (reviewNote !== null && typeof reviewNote !== 'string')) throw new TypeError('Explicit confirmation, record type and exact version are required');
      return request('rpc/confirm_clinical_record', { method: 'POST', body: { p_entity_type: entityType, p_id: id(recordId), p_expected_updated_at: expectedUpdatedAt, p_confirm: true, p_review_note: reviewNote } });
    },
    reviewFeedback: ({ feedbackId, decision, confirmed }) => {
      if (!['accepted','rejected'].includes(decision) || confirmed !== true) throw new TypeError('Explicit review decision is required');
      return request('rpc/review_pharmacist_feedback', { method: 'POST', body: { p_id: id(feedbackId), p_decision: decision, p_confirm: true } });
    },
  });
}
