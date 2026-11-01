// n8n Code node: "Build Structuring AI Request" (Run Once for All Items)
// Assembles the OpenAI request that converts raw label excerpts into the
// structured clinical_drugs draft record. Zero-hallucination: anything not in
// the excerpts becomes the explicit "Not specified in this label" placeholder
// so downstream reviewers can see exactly what the source does not state.
const first = $input.first().json;
const getenv = (name) => {
  try { if ($env && typeof $env[name] === 'string' && $env[name]) return $env[name]; } catch (err) { /* env access blocked */ }
  try { const t = process.env[name]; return t ? String(t) : ''; } catch (err) { return ''; }
};

const label = first.label || {};
const SOURCE_DISPLAY = first.label_source === 'dailymed' ? 'DailyMed SPL' : 'OpenFDA label';
const PLACEHOLDER = 'Not specified in this ' + SOURCE_DISPLAY + ' - verify via Lexicomp/Trissel\'s';

const SYSTEM_PROMPT = [
  'You are a Medical Data Structuring Specialist. You receive raw drug labeling excerpts (OpenFDA label sections or DailyMed SPL text) plus normalized RxNorm identifiers.',
  'Your only task is to produce a structured bundle that our PostgreSQL database stores as an UNVERIFIED clinical_drugs draft, to be reviewed by clinical pharmacists.',
  '',
  'STRICT SAFETY RULES:',
  '1. ZERO HALLUCINATION: extract only facts explicitly present in the provided excerpts and tables. If a field (e.g., refrigerated stability, D5W compatibility, further dilution volume) is NOT in the provided text, use exactly this placeholder string: "' + PLACEHOLDER + '". Never guess, never fill gaps from outside memory.',
  '2. Preserve explicit numbers, units, concentrations, diluents and storage durations verbatim from the label text.',
  '3. Distinguish clearly: reconstitution = dissolving dry powder inside the vial; further_dilution = diluting the reconstituted solution into an IV bag (NS, D5W, LR...).',
  '4. Pay special attention to table content ([TABLE] blocks preserved in the excerpts) - dosing tables and dilution tables must be flattened faithfully.',
  '5. Identity fields: use the provided rxcui and generic_name exactly as given; never rename them from label text.',
  '6. Do NOT set any verification fields. The record stays an unverified draft for pharmacist review.',
  '7. renal_cutoffs entries must come only from label text that states adjusted doses by renal function thresholds (CrCl, eGFR, SCr); quote the exact threshold wording. If nothing found, return an empty array.',
  '8. brand_names and routes come only from the provided metadata arrays.',
  '9. Output only the JSON object required by the schema.',
].join('\n');

const hadContent = Object.values(label.excerpts || {}).some((v) => v && v.trim().length > 0);
const userParts = [
  'RxCUI (use as-is): ' + JSON.stringify(first.rxcui),
  'Normalized generic name (use as-is): ' + JSON.stringify(first.generic_name),
  'Requested route (may be unspecified): ' + JSON.stringify(first.requested_route),
  'Source + provenance: ' + first.label_source + ' | ' + String(label.source_reference || '') + ' | version ' + String(label.source_version || ''),
  'Label metadata: ' + JSON.stringify({
    brand_names: label.brand_names,
    routes: label.routes,
    manufacturer: label.records && label.records[0] ? label.records[0].manufacturer : undefined,
    title: label.doc ? label.doc.title : undefined,
  }),
];
for (const [key, value] of Object.entries(label.excerpts || {})) {
  if (value && String(value).trim().length > 0) userParts.push(key + ':\n' + value);
}
if (!hadContent) {
  userParts.push('No usable dosing sections were available in this document; use the placeholder string for every dosage field.');
}

const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['generic_name', 'brand_names', 'routes', 'ingredients', 'dosage_data', 'preparation_dilution', 'stability_data', 'renal_hepatic_adjustment', 'dialysis_data', 'contraindications'],
  properties: {
    generic_name: { type: 'string' },
    brand_names: { type: 'array', additionalItems: false, items: { type: 'string' } },
    routes: { type: 'array', additionalItems: false, items: { type: 'string' } },
    ingredients: { type: 'array', additionalItems: false, items: { type: 'string' } },
    dosage_data: {
      type: 'object',
      additionalProperties: false,
      required: ['standard_adult_dose', 'max_daily_dose', 'dose_by_indication'],
      properties: {
        standard_adult_dose: { type: 'string' },
        max_daily_dose: { type: 'string' },
        dose_by_indication: { type: 'array', additionalItems: false, items: { type: 'object', additionalProperties: false, required: ['indication', 'dose'], properties: { indication: { type: 'string' }, dose: { type: 'string' } } } },
      },
    },
    preparation_dilution: {
      type: 'object',
      additionalProperties: false,
      required: ['reconstitution', 'compatible_diluents', 'further_dilution_volume', 'final_concentration_range', 'administration_rate'],
      properties: {
        reconstitution: { type: 'string' },
        compatible_diluents: { type: 'array', additionalItems: false, items: { type: 'string' } },
        further_dilution_volume: { type: 'string' },
        final_concentration_range: { type: 'string' },
        administration_rate: { type: 'string' },
      },
    },
    stability_data: {
      type: 'object',
      additionalProperties: false,
      required: ['reconstituted_vial_stability', 'diluted_infusion_room_temp', 'diluted_infusion_refrigerated', 'light_protection_required', 'incompatibilities'],
      properties: {
        reconstituted_vial_stability: { type: 'string' },
        diluted_infusion_room_temp: { type: 'string' },
        diluted_infusion_refrigerated: { type: 'string' },
        light_protection_required: { type: ['boolean', 'string'] },
        incompatibilities: { type: 'string' },
      },
    },
    renal_hepatic_adjustment: {
      type: 'object',
      additionalProperties: false,
      required: ['renal_cutoffs', 'hepatic_adjustment'],
      properties: {
        renal_cutoffs: { type: 'array', additionalItems: false, items: { type: 'object', additionalProperties: false, required: ['renal_function_statements', 'adjusted_dose'], properties: { renal_function_statements: { type: 'string' }, adjusted_dose: { type: 'string' } } } },
        hepatic_adjustment: { type: 'string' },
      },
    },
    dialysis_data: {
      type: 'object',
      additionalProperties: false,
      required: ['dosing_notes'],
      properties: { dosing_notes: { type: 'string' } },
    },
    contraindications: {
      type: 'object',
      additionalProperties: false,
      required: ['summary', 'highlights'],
      properties: { summary: { type: 'string' }, highlights: { type: 'array', additionalItems: false, items: { type: 'string' } } },
    },
  },
};

const requestBody = {
  model: getenv('CLINOVA_STRUCTURING_MODEL') || 'gpt-4.1-mini',
  temperature: 0,
  response_format: { type: 'json_schema', json_schema: { name: 'clinova_structured_monograph', strict: true, schema } },
  messages: [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: userParts.join('\n') },
  ],
};

return [{ json: { ...first, structuring_request_body: requestBody, structuring_placeholder: PLACEHOLDER, structuring_label_had_content: hadContent } }];
