// n8n Code node: "Validate Structured Record" (Run Once for All Items)
// Type/shape validation of the structuring agent output. The record is only
// stored when the shape is right; identity fields are enforced from RxNorm and
// verification fields are explicitly rejected (draft stays unverified).
const first = $input.first().json;

function failure(reason) {
  return [{ json: { ...first, structured_invalid: true, structured_invalid_reason: reason } }];
}

if (first && first.error !== undefined) {
  return failure('Structuring AI call failed: ' + String((first.error && (first.error.message || JSON.stringify(first.error))) || 'request error'));
}
const content = first.choices && first.choices[0] && first.choices[0].message && first.choices[0].message.content;
if (!content) return failure('Structuring AI returned no content.');
let record;
try {
  record = JSON.parse(content);
} catch (err) {
  return failure('Structuring AI content was not valid JSON.');
}

const PLACEHOLDER_MATCH = /not specified in this /i;
const rxNormData = $('RxNorm Normalizer').first().json.rxnorm;

const errors = [];
function checkString(obj, key, max) {
  const v = obj ? obj[key] : undefined;
  if (typeof v !== 'string' || v.trim().length === 0) {
    errors.push(key + ' must be a non-empty string');
    return '';
  }
  if (v.length > (max || 4000)) errors.push(key + ' exceeds length cap');
  return typeof v === 'string' ? v.trim() : '';
}
function checkArrayString(obj, key, maxLen) {
  const v = obj ? obj[key] : undefined;
  if (!Array.isArray(v)) {
    errors.push(key + ' must be an array');
    return [];
  }
  return v.slice(0, maxLen || 10).map((x) => String(x)).filter(Boolean);
}

const genericName = checkString(record, 'generic_name', 200);
checkArrayString(record, 'brand_names', 8);
checkArrayString(record, 'routes', 8);
checkArrayString(record, 'ingredients', 8);
if (record.dosage_data && typeof record.dosage_data !== 'object') errors.push('dosage_data must be an object');
if (record.preparation_dilution && typeof record.preparation_dilution !== 'object') errors.push('preparation_dilution must be an object');
if (record.stability_data && typeof record.stability_data !== 'object') errors.push('stability_data must be an object');
if (record.renal_hepatic_adjustment && typeof record.renal_hepatic_adjustment !== 'object') errors.push('renal_hepatic_adjustment must be an object');
if (Array.isArray(record.renal_hepatic_adjustment && record.renal_hepatic_adjustment.renal_cutoffs)) {
  for (const c of record.renal_hepatic_adjustment.renal_cutoffs.slice(0, 12)) {
    if (!c || typeof c.renal_function_statements !== 'string' || typeof c.adjusted_dose !== 'string') errors.push('renal_cutoffs entries are malformed');
  }
} else if (record.renal_hepatic_adjustment && record.renal_hepatic_adjustment.renal_cutoffs !== undefined && !Array.isArray(record.renal_hepatic_adjustment.renal_cutoffs)) {
  errors.push('renal_cutoffs must be an array');
}

if (errors.length) {
  return failure(errors.join('; '));
}

// Enforce identities from RxNorm (the label is never allowed to re-brand the row)
const finalRecord = {
  rxcui: String(rxNormData.target_rxcui),
  generic_name: String(rxNormData.target_generic_name || genericName).toLowerCase(),
  brand_names: (Array.isArray(record.brand_names) ? record.brand_names : []).map(String).slice(0, 8),
  ingredients: (Array.isArray(record.ingredients) && record.ingredients.length ? record.ingredients : []).map(String).slice(0, 8),
  routes: (Array.isArray(record.routes) && record.routes.length ? record.routes : []).map(String).slice(0, 8),
  dosage_data: record.dosage_data || null,
  preparation_dilution: record.preparation_dilution || null,
  stability_data: record.stability_data || null,
  renal_hepatic_adjustment: record.renal_hepatic_adjustment || null,
  dialysis_data: { dosing_notes: (record.dialysis_data && record.dialysis_data.dosing_notes) || String(first.structuring_placeholder || '') },
  contraindications: record.contraindications || null,
  clinical_notes: '',
  source: first.label_source,
  source_reference: String((first.label && first.label.source_reference) || ''),
  source_url: String((first.label && first.label.source_url) || ''),
  retrieved_at: new Date().toISOString(),
  verification_status: 'draft',
};

return [{ json: { ...first, structured_record: finalRecord, structured_invalid: false } }];
