/** Deterministic, explicitly formatted case observations. Never infer data,
 * convert units, interpret free text, or produce clinical advice. */
const numeric = {
  age_years: ['years', /^([0-9]+(?:\.[0-9]+)?) years$/],
  weight_kg: ['kg', /^([0-9]+(?:\.[0-9]+)?) kg$/],
  height_cm: ['cm', /^([0-9]+(?:\.[0-9]+)?) cm$/],
  scr: [null, /^([0-9]+(?:\.[0-9]+)?) (mg\/dL|umol\/L|µmol\/L|μmol\/L)$/],
};
const enums = {
  sex: ['male','female'], pregnancy_status: ['pregnant','not pregnant'],
  renal_function_stability: ['stable','unstable','non-steady-state'],
  dialysis_status: ['no dialysis','HD','CRRT','PD'],
  requested_route: ['IV','IM','PO','SC','ORAL','INTRAVENOUS','INTRAMUSCULAR','SUBCUTANEOUS'],
};
export const PRODUCT_FIELDS = Object.freeze({product_strength:'strength',product_formulation:'formulation',product_manufacturer:'manufacturer',product_ndc:'ndc',product_set_id:'set_id',product_rxcui:'rxcui',product_brand:'brand'});
const fields = new Set([...Object.keys(numeric), ...Object.keys(enums), ...Object.keys(PRODUCT_FIELDS), 'target_drug','current_medications']);
export function parseCaseNote(text, messageId) {
  if (typeof text !== 'string' || text.length > 500 || /[\x00-\x1f\x7f]/.test(text)) throw new TypeError('Invalid case observation');
  const i = text.indexOf('=');
  const field = text.slice(0,i), raw = text.slice(i+1).trim();
  if (i < 1 || !fields.has(field) || !raw || raw.length > 200) throw new TypeError('Invalid case observation');
  let value = raw, unit = '';
  if (numeric[field]) {
    const match = raw.match(numeric[field][1]);
    if (!match || !Number.isFinite(Number(match[1])) || (field === 'age_years' ? Number(match[1]) < 0 : Number(match[1]) <= 0)) throw new TypeError('Explicit valid value and unit required');
    value = match[1]; unit = numeric[field][0] || match[2];
  }
  if (field === 'product_rxcui' && !/^\d{1,20}$/.test(raw)) throw new TypeError('Invalid product RxCUI');
  if (field === 'product_ndc' && !/^[0-9-]{1,20}$/.test(raw)) throw new TypeError('Invalid product NDC');
  if (field === 'product_set_id' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) throw new TypeError('Invalid set ID');
  if (enums[field] && !enums[field].includes(raw)) throw new TypeError('Invalid explicit status');
  return { field, value, unit, quote: text, message_id: messageId };
}
export async function extractStructuredNotes(messages) {
  let lastReset = -1, lastTarget = -1;
  for (let i=0; i<messages.length; i++) {
    if (messages[i].text === '@medications-reset') lastReset=i;
    if (messages[i].text.startsWith('target_drug=')) lastTarget=i;
  }
  const observations=[];
  for (let i=0; i<messages.length; i++) {
    const m=messages[i]; if (m.text.startsWith('@')) continue;
    const observation=parseCaseNote(m.text,m.id);
    if (PRODUCT_FIELDS[observation.field]) continue;
    // A route for a previous target cannot silently carry over to a new drug.
    if (observation.field === 'requested_route' && i < lastTarget) continue;
    if (observation.field === 'current_medications' && i < lastReset) continue;
    observations.push(observation);
  }
  return { observations };
}
