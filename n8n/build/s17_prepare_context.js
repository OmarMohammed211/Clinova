// n8n Code node: "Prepare Clinical Context" (Run Once for All Items)
// Assembles the failing context (patient, renal assessment, normalized meds,
// stored drug record, verification badge, dose gate) for the decision agent.
const first = $input.first().json;
const rxNormData = $('RxNorm Normalizer').first().json.rxnorm;
const patientData = $('Validate Patient Information').first().json.patient;
const renal = $('Renal Function Assessment').first().json.renal_assessment;

let record = null;
try { record = $('Extract Fresh Stored Draft').first().json.record || null; } catch (err) { /* fresh path not executed */ }
if (!record) {
  try { record = $('Extract Stored Drug Draft').first().json.record || null; } catch (err) { /* cache path only */ }
}
const recordRow = record || {};

// Verbatim fail-closed dose gate from src/safety/response.js
const DOSE_GATE = {
  allowed: false,
  reason: 'Patient-specific dosing is not available: clinical requirements, applicable source evidence and safety review have not been validated.',
  advice: 'Consult an appropriately qualified pharmacist and current applicable sources.',
};

const badge = recordRow.verification_status === 'verified'
  ? '✅ [Verified source, reviewed clinically]'
  : '⚠️ [Automatic source (' + (recordRow.source || 'unknown') + ') — requires pharmacist verification]';

const context = {
  patient: patientData,
  renal_assessment: renal,
  normalized_medication_identity: {
    target: {
      original_input: rxNormData.target.original_input,
      rxcui: rxNormData.target_rxcui,
      normalized_name: rxNormData.target_generic_name,
      status: rxNormData.target_status,
      term_type: rxNormData.target.term_type,
      identity_level: rxNormData.target.identity_level || null,
      ingredients: rxNormData.target.ingredients || [],
      ambiguous_candidates_when_not_exact: rxNormData.target_status === 'normalized' ? [] : rxNormData.target_candidates,
      clinical_identity_confirmed: false,
    },
    current_medications: rxNormData.normalized_current_medications.map((m) => ({
      original_input: m.original_input,
      rxcui: m.rxcui,
      normalized_name: m.normalized_name,
      status: m.status,
    })),
    unresolved_current_medications: rxNormData.unresolved_current_medications,
    requested_route: rxNormData.requested_route,
  },
  drug_record: recordRow && recordRow.id
    ? {
        id: recordRow.id,
        rxcui: recordRow.rxcui,
        generic_name: recordRow.generic_name,
        brand_names: recordRow.brand_names,
        ingredients: recordRow.ingredients,
        routes: recordRow.routes,
        dosage_data: recordRow.dosage_data,
        preparation_dilution: recordRow.preparation_dilution,
        stability_data: recordRow.stability_data,
        renal_hepatic_adjustment: recordRow.renal_hepatic_adjustment,
        dialysis_data: recordRow.dialysis_data,
        contraindications: recordRow.contraindications,
        clinical_notes: recordRow.clinical_notes,
        verification_status: recordRow.verification_status,
        source: recordRow.source,
        source_reference: recordRow.source_reference,
        source_url: recordRow.source_url,
        version: recordRow.version,
        updated_at: recordRow.updated_at,
      }
    : null,
  verification_badge: badge,
  dose_gate: DOSE_GATE,
  identity_confirmation_flag: 'clinical_identity_confirmed=false: the pharmacist must confirm the exact identity when the answer depends on product/ingredient selection.',
};

return [{ json: { ...first, clinical_context: context } }];
