// Transport-only allowlist. No service-provided prose, AI text or clinical
// values can be sent; every clinical recommendation remains unavailable.
const raw = $input.first().json || {};
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const kinds = ['observation','product','medications_reset','reconciliation','resolution'];
const statuses = ['case_created','confirmation_required','change_confirmed','clarification_required','case_incomplete','reconciliation_required','assessment_unavailable','renal_calculated','renal_incomplete','case_expired','invalid_input','service_unavailable'];
const caseStatuses = ['case_created','confirmation_required','change_confirmed','clarification_required','case_incomplete','reconciliation_required','assessment_unavailable','renal_calculated','renal_incomplete'];
let valid = raw.version === 1 && statuses.includes(raw.status);
if (caseStatuses.includes(raw.status)) valid = valid && typeof raw.case_id === 'string' && idPattern.test(raw.case_id) && Number.isInteger(raw.revision) && raw.revision >= 0 && raw.revision <= 1000000;
if (raw.status === 'confirmation_required') valid = valid && typeof raw.confirmation_token === 'string' && idPattern.test(raw.confirmation_token) && kinds.includes(raw.kind);
if (raw.status === 'change_confirmed') valid = valid && kinds.includes(raw.kind);
if (raw.unresolved_count !== undefined) valid = valid && Number.isInteger(raw.unresolved_count) && raw.unresolved_count >= 0 && raw.unresolved_count <= 100;
if (raw.unresolved_medications !== undefined) valid = valid && Array.isArray(raw.unresolved_medications) && raw.unresolved_medications.length <= 50 && raw.unresolved_medications.every(m => m && ['target','current'].includes(m.role) && ['ambiguous','not_found','api_error'].includes(m.status) && (m.role === 'target' ? m.index === null : Number.isInteger(m.index) && m.index >= 0 && m.index < 49));
let text = 'Service unavailable or response invalid. Please try again later.';
if (valid) {
  if (raw.status === 'case_created') text = 'Synthetic case created: ' + raw.case_id + '. Use /case ' + raw.case_id + ' set field=value.';
  else if (raw.status === 'confirmation_required') {
    const descriptions = { observation:'patient or medication observation', product:'product detail', medications_reset:'medication-list reset', reconciliation:'medication-list reconciliation', resolution:'conflict resolution' };
    text = 'Confirm the staged ' + descriptions[raw.kind] + '. Case: ' + raw.case_id + '. Confirm with /case ' + raw.case_id + ' confirm ' + raw.confirmation_token + ' ' + raw.revision + '.';
  }
  else if (raw.status === 'change_confirmed') text = 'Change confirmed for case ' + raw.case_id + '. Revision: ' + raw.revision + '.';
  else if (raw.status === 'clarification_required') {
    text = 'Clarification is required before assessment.';
    if (Array.isArray(raw.unresolved_medications) && raw.unresolved_medications.length) text += ' Unresolved: ' + raw.unresolved_medications.map(m => m.role === 'target' ? 'target medication' : 'current medication ' + (m.index + 1)).join(', ') + '.';
  }
  else if (raw.status === 'reconciliation_required') text = 'Confirm the complete medication list for this case before assessment.';
  else if (raw.status === 'case_incomplete') text = 'Case information is recorded but may be incomplete; review and confirm the medication list.';
  else if (raw.status === 'renal_incomplete') text = 'Renal estimate is unavailable or incomplete; review required inputs and weight selection.';
  else if (raw.status === 'renal_calculated') text = 'Renal calculation processed; values remain withheld pending independent validation.';
  else if (raw.status === 'case_expired') text = 'Case expired. Start a new synthetic case.';
  else if (raw.status === 'invalid_input') text = 'Input not accepted. Use the documented case commands and explicit units.';
  else if (raw.status === 'assessment_unavailable') text = 'Research status processed; clinical assessment remains unavailable.';
}
text += '\n\nClinical safety hold: no diagnosis, dosing, preparation or interaction recommendation is available. Do not submit real patient information.';
return [{json:{reply_text:text}}];
