// Foundation only: no evidence-backed recommendation engine has been validated.
// All patient-specific dose requests must therefore fail closed.
export function patientSpecificDoseGate() {
  return {
    allowed: false,
    reason: 'Patient-specific dosing is not available: clinical requirements, applicable source evidence and safety review have not been validated.',
    advice: 'Consult an appropriately qualified pharmacist and current applicable sources.',
  };
}

/** Phase 1 restricted renderer: never accepts or emits AI-authored prose,
 * doses, preparation instructions, label excerpts, or inferred negatives.
 * This is a safe status report, not a clinical assessment. */
export function renderSafetyStatus({ normalized, labeling, interactions } = {}) {
  const escape = x => String(x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const all = normalized && Array.isArray(normalized.current_medications) && normalized.target_drug ? [normalized.target_drug, ...normalized.current_medications] : null;
  const unresolved = all ? all.filter(m => !m || m.status !== 'normalized') : [];
  const lines = ['Verification status: unverified research only.', 'Definitive clinical assessment, dosing and preparation recommendations are unavailable.'];
  if (!all) lines.push('Medication reconciliation is unavailable; clarify all medications.');
  else if (unresolved.length) {
    lines.push('Clarification required for the following medications:');
    for (const m of unresolved) lines.push('• Unresolved input (not a recommendation): <code>' + escape(typeof m?.original_input === 'string' ? m.original_input.slice(0, 200) : 'unknown medication') + '</code>');
  } else lines.push('Normalized identities still require clinical confirmation.');
  if (!labeling || !labeling.product_match || labeling.product_match.status !== 'product_review_required') lines.push('Applicable product-specific label evidence is missing or requires clarification.');
  else lines.push('Product metadata match requires pharmacist review; no label is selected automatically.');
  const pairs = interactions?.pairs;
  if (!Array.isArray(pairs) || !pairs.length || pairs.some(p => !p || p.status !== 'interaction_found')) lines.push('Interaction coverage is incomplete or no record was found; this is not proof that an interaction is absent.');
  else lines.push('Interaction source coverage and applicability require review; no definitive interaction assessment is provided.');
  const provenance = [];
  for (const s of [labeling?.openfda, labeling?.dailymed]) {
    if (s && ['openFDA','DailyMed'].includes(s.source) && typeof s.retrieved_at === 'string' && Number.isFinite(Date.parse(s.retrieved_at))) provenance.push(`${s.source} (${s.source === 'openFDA' ? 'https://open.fda.gov/apis/drug/label/' : 'https://dailymed.nlm.nih.gov/dailymed/webservices-help/v2/spls_api.cfm'}), retrieved ${new Date(s.retrieved_at).toISOString()}`);
  }
  lines.push(provenance.length ? 'Source provenance: ' + provenance.join('; ') + '. Candidate metadata only.' : 'Source provenance: unavailable.');
  return { status: 'assessment_unavailable', verification_status: 'unverified', reply_html: lines.join('\n'), ai_prose_used: false };
}
