// n8n Code node: "Build Curator AI Request" (Run Once for All Items)
// The curator drafts changes as PROPOSED values only. Verification stays with
// the pharmacist confirmation RPC; identity fields and verification columns
// are out of scope by schema.
const first = $input.first().json;
const getenv = (name) => {
  try { if ($env && typeof $env[name] === 'string' && $env[name]) return $env[name]; } catch (err) { /* env access blocked */ }
  try { const t = process.env[name]; return t ? String(t) : ''; } catch (err) { return ''; }
};

const SYSTEM_PROMPT = `You are a Clinical Database Curator (human-in-the-loop updater). A clinical pharmacist sent a correction, addition or verification note for a drug monograph (from Lexicomp, Trissel's, or a hospital protocol).

TASK:
1. Compare current_db_record JSON with the pharmacist's correction text and the original bot message quote supplied below.
2. Produce change_summary: a concise bilingual (Arabic + English) confirmation of what you are proposing to change.
3. Produce proposed_changes containing ONLY the fields the pharmacist actually corrected or added (from: dosage_data, preparation_dilution, stability_data, renal_hepatic_adjustment, contraindications, dialysis_data). Every field you change must be the COMPLETE new object for that column (not a diff fragment). Unchanged columns must be null.
4. clinical_notes_append: short new note (one text paragraph) summarizing pharmacist-specific practical tips it makes sense to persist; null if none.
5. NEVER touch verification columns, ids, rxcui, generic_name or any identity field. NEVER mark anything verified. The database stores proposals as pending pharmacist_feedback; publication happens only through the pharmacist's explicit confirmation RPC.
6. Preserve the pharmacist's explicit numbers/wording verbatim inside the proposal.
7. If the correction contradicts itself or lacks the data needed for a complete field object, propose NOTHING for that field and explain in change_summary.
8. Output only the JSON object required by the schema.`;

const currentRecord = first.record || {};
const correctionData = $('Identify Correction Drug').first().json.correction_drug || {};
const validatedIn = $('Validate Patient Information').first().json;
const userPayload = {
  drug_identity: { rxcui: correctionData.rxcui, generic_name: correctionData.generic_name },
  current_db_record: {
    dosage_data: currentRecord.dosage_data,
    preparation_dilution: currentRecord.preparation_dilution,
    stability_data: currentRecord.stability_data,
    renal_hepatic_adjustment: currentRecord.renal_hepatic_adjustment,
    dialysis_data: currentRecord.dialysis_data,
    contraindications: currentRecord.contraindications,
    clinical_notes: currentRecord.clinical_notes,
    verification_status: currentRecord.verification_status,
    updated_at: currentRecord.updated_at,
  },
  original_bot_message: String(validatedIn.original_bot_message_text || ''),
  pharmacist_correction_text: String(validatedIn.pharmacist_correction_text || ''),
};

const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['change_summary', 'proposed_changes', 'clinical_notes_append'],
  properties: {
    change_summary: { type: 'string' },
    proposed_changes: {
      type: 'object',
      additionalProperties: false,
      required: ['dosage_data', 'preparation_dilution', 'stability_data', 'renal_hepatic_adjustment', 'contraindications', 'dialysis_data'],
      properties: {
        dosage_data: { type: ['object', 'null'] },
        preparation_dilution: { type: ['object', 'null'] },
        stability_data: { type: ['object', 'null'] },
        renal_hepatic_adjustment: { type: ['object', 'null'] },
        contraindications: { type: ['object', 'null'] },
        dialysis_data: { type: ['object', 'null'] },
      },
    },
    clinical_notes_append: { type: ['string', 'null'] },
  },
};

const requestBody = {
  model: getenv('CLINOVA_CURATOR_MODEL') || 'gpt-4.1-mini',
  temperature: 0,
  response_format: { type: 'json_schema', json_schema: { name: 'clinova_proposed_curations', strict: true, schema } },
  messages: [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: 'Curator inputs: ' + JSON.stringify(userPayload) },
  ],
};

return [{ json: { ...first, curator_request_body: requestBody } }];
