// n8n Code node: "Build Clinical Query Log" (Run Once for All Items)
// Clinical queries table records the query AND its response for traceability.
// Context is pulled from exclusive node references because HTTP nodes between
// here and the earlier steps replace the item payload.
const first = $input.first().json;
const base = $('Decode Incoming Update').first().json;
const ctx = $('Prepare Clinical Context').first().json.clinical_context;
const renal = $('Renal Function Assessment').first().json.renal_assessment;
const validated = $('Validate Patient Information').first().json;
const finalReply = $('Assemble Final Response').first().json;
const interactionsResult = (() => {
  try { return $('Map Interaction Results').first().json.interactions_result; } catch (err) { return null; }
})();
let labelSource = null;
try { labelSource = $('Prepare Label Context').first().json.label_source; } catch (err) { /* cache-hit path has no label fetch */ }

return [{
  json: {
    ...first,
    query_log_body: {
      telegram_user_id: String(base.telegram_user_id),
      patient_case_reference: 'tg:' + String(base.chat_id || '') + ':' + String(base.message_id || ''),
      extracted_patient_data: {
        patient: ctx.patient,
        patient_validation: validated.patient_validation || null,
        identity_confirmed: false,
      },
      requested_drugs: {
        target_drug: ctx.normalized_medication_identity.target,
        current_medications: ctx.normalized_medication_identity.current_medications,
        unresolved_current_medications: ctx.normalized_medication_identity.unresolved_current_medications,
        requested_route: ctx.normalized_medication_identity.requested_route,
      },
      calculations: renal,
      response: {
        telegram_html: finalReply.reply_html,
        used_fallback: finalReply.reply_used_fallback,
        fallback_reason: finalReply.reply_fallback_reason,
        verification_badge: ctx.verification_badge,
      },
      source_metadata: {
        drug_record_id: ctx.drug_record ? ctx.drug_record.id : null,
        drug_record_version: ctx.drug_record ? ctx.drug_record.version : null,
        record_verification_status: ctx.drug_record ? ctx.drug_record.verification_status : null,
        record_source: ctx.drug_record ? ctx.drug_record.source : null,
        record_source_reference: ctx.drug_record ? ctx.drug_record.source_reference : null,
        label_source: labelSource,
        interactions_summary: interactionsResult ? interactionsResult.summary : null,
        renal_calculation_status: renal ? renal.calculation_status : null,
        responded_at: new Date().toISOString(),
      },
    },
  },
}];
