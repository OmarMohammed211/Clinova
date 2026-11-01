// n8n Code node: "Build Feedback Proposal" (Run Once for All Items)
// Persists the curator's validated proposal as a PENDING pharmacist_feedback
// row. review_status stays 'pending'; reviewers must use the pharmacist RPC.
// Durable drug fields are pulled from exclusive node references because HTTP
// nodes replaced the item payload upstream.
const first = $input.first().json;
const base = $('Decode Incoming Update').first().json;
const drugRecord = $('Extract Curated Draft').first().json.record || {};
const correctionData = $('Identify Correction Drug').first().json.correction_drug || {};
const validatedIn = $('Validate Patient Information').first().json;

const now = new Date().toISOString();
const body = {
  pharmacist_telegram_id: String(base.telegram_user_id),
  drug_id: String(drugRecord.id),
  feedback_type: 'correction',
  original_data: {
    drug_identity: { rxcui: correctionData.rxcui, generic_name: correctionData.generic_name },
    record_id: drugRecord.id,
    record_version: drugRecord.version,
    record_updated_at: drugRecord.updated_at,
    record_verification_status: drugRecord.verification_status,
    current_snapshot: {
      dosage_data: drugRecord.dosage_data,
      preparation_dilution: drugRecord.preparation_dilution,
      stability_data: drugRecord.stability_data,
      renal_hepatic_adjustment: drugRecord.renal_hepatic_adjustment,
      dialysis_data: drugRecord.dialysis_data,
      contraindications: drugRecord.contraindications,
      clinical_notes: drugRecord.clinical_notes,
    },
  },
  suggested_changes: first.suggested_changes,
  pharmacist_comment: (String(validatedIn.pharmacist_correction_text || '').slice(0, 4000) + '\n← correction text | change_summary: ' + String(first.change_summary || '')).slice(0, 8000),
  source_reference: 'rxnorm:' + String(correctionData.rxcui) + '|' + 'telegram_chat:' + String(base.chat_id) + '|' + now,
};

return [{
  json: {
    ...first,
    feedback_body_v2: body,
    knowledge_update_at: now,
  },
}];
