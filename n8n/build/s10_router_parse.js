// n8n Code node: "Parse Router Output" (Run Once for All Items)
const first = $input.first().json;
const base = $('Decode Incoming Update').first().json;

function failure(reason) {
  return [{
    json: {
      ...base,
      intent: 'unsupported',
      router_raw_error: reason,
      missing_critical_info: [],
      patient: {},
      medications: {},
      pharmacist_correction_text: '',
    },
  }];
}

async function parseBody() {
  if (first && first.error !== undefined) {
    return failure('OpenAI request failed: ' + String((first.error && (first.error.message || JSON.stringify(first.error))) || 'request error'));
  }
  const choice = first && first.choices && first.choices[0] && first.choices[0].message;
  const content = choice && typeof choice.content === 'string' ? choice.content : '';
  if (!content) {
    return failure('Router AI returned no content');
  }
  let parsed = null;
  try {
    parsed = JSON.parse(content);
  } catch (err) {
    return failure('Router AI content was not valid JSON');
  }
  const intent = ['clinical_query', 'knowledge_update', 'unsupported'].includes(parsed.intent) ? parsed.intent : 'unsupported';
  let patient = parsed.patient && typeof parsed.patient === 'object' ? parsed.patient : {};
  let medications = parsed.medications && typeof parsed.medications === 'object' ? parsed.medications : {};
  // Apply self-reported conversion (explicit µmol/L → mg/dL, magnitude rule enforced downstream)
  if (patient.scr && patient.scr_converted_mg_dl != null) {
    patient.converted_scr = { value: Number(patient.scr_converted_mg_dl), converted_from: patient.scr };
  }
  medications.current_medications = Array.isArray(medications.current_medications) ? medications.current_medications.map((s) => String(s)).filter(Boolean) : [];
  medications.target_drug = String(medications.target_drug || '').trim();
  if (!medications.requested_route) medications.requested_route = 'unspecified';
  return [{
    json: {
      ...base,
      intent,
      missing_critical_info: Array.isArray(parsed.missing_critical_info) ? parsed.missing_critical_info.map(String) : [],
      patient,
      medications,
      pharmacist_correction_text: String(parsed.pharmacist_correction_text || ''),
      router_model_output: parsed,
    },
  }];
}

return parseBody();
