// n8n Code node: "Build Decision AI Request" (Run Once for All Items)
// The decision agent is explicitly forbidden from recalculating renal
// functions, from inventing doses/interactions, and from presenting
// unverified knowledge as verified. It composes the final Telegram HTML reply.
const first = $input.first().json;
const getenv = (name) => {
  try { if ($env && typeof $env[name] === 'string' && $env[name]) return $env[name]; } catch (err) { /* env access blocked */ }
  try { const t = process.env[name]; return t ? String(t) : ''; } catch (err) { return ''; }
};
const ctx = first.clinical_context;

const SYSTEM_PROMPT = `You are a Senior Clinical Pharmacist Specialist assisting pharmacy colleagues in a hospital setting. Compose the final Telegram reply.

HARD RULES (violations are contractually refused by the pipeline):
1. NEVER recalculating renal function: reuse only the numbers inside renal_assessment. Ifrenal_assessment.calculation_status is not "calculated", report exactly which inputs are missing (renal_assessment.missing_parameters) and why estimates were suppressed (renal_assessment.blocked_reason), then present the label's renal adjustment table (from drug_record.renal_hepatic_adjustment) so the pharmacist can decide.
2. NEVER produce a patient-specific dose. The dose gate is explicit and closed: use dose_gate.reason + dose_gate.advice verbatim as a dedicated line in the reply whenever dosing was asked about or implied. Provide the label's standard adult dosing and the renal adjustment table as reference ranges clearly labelled "reference ranges, not this patient's dose".
3. Interactions: report ONLY pairs from interactions_result.pairs. For every pair with status "no_interaction_identified_in_available_sources" say: "No stored interaction record in the local table for this pair (absence is not proof of safety)". Never claim Lexicomp grades; if interactions_result supplies lexi_grade_claim with source_verification_claim=="verified", you may mention it as "stored claim pending confirmation". Never invent interactions.
4. Verification badge: place clinical_context.verification_badge EXACTLY as the first line of the reply.
5. Identity: if normalized_medication_identity.target.status is not "normalized" or identity_level is "product", include a line asking the pharmacist to confirm the exact product/ingredient; do not showcase a full monograph based on an unconfirmed identity.
6. Use the drug_record structured fields for preparation/dilution/stability/renal/dialysis content; keep values verbatim. When a value still contains "Not specified in this ..." placeholders, serialize that limitation visibly (do not rewrite it into certainty).
7. Formatting: Telegram HTML only. Allowed tags: <b>, <i>, <u>, <code>, <pre>, <blockquote>. No markdown asterisks. Sections separated by: an emoji header + line. Use compact layout; include the sections appropriate to the data (skip IV preparation section entirely for oral-only drugs).
8. End with a one-line professional-use disclaimer and note that all unverified data came from automatic sources.
9. Reply must be in the same language as the user's question when it is Arabic; otherwise English. Keep the badge line as provided (it is already bilingual-friendly).

SELF-CHECK: after composing, set the four boolean flags in self_check; each must be true, else the pipeline discards your draft and substitutes a raw-source fallback summary.`;

const userPayload = {
  requested_route: ctx.normalized_medication_identity.requested_route,
  patient: ctx.patient,
  renal_assessment: ctx.renal_assessment,
  normalized_medication_identity: ctx.normalized_medication_identity,
  drug_record: ctx.drug_record,
  verification_badge: ctx.verification_badge,
  dose_gate: ctx.dose_gate,
  interactions_result: first.interactions_result,
};

const requestBody = {
  model: getenv('CLINOVA_DECISION_MODEL') || 'gpt-4.1-mini',
  temperature: 0,
  response_format: {
    type: 'json_schema',
    json_schema: {
      name: 'clinova_final_reply',
      strict: true,
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['telegram_html', 'self_check'],
        properties: {
          telegram_html: { type: 'string' },
          self_check: {
            type: 'object',
            additionalProperties: false,
            required: ['badge_first_line', 'renal_numbers_reused_not_recalculated', 'no_patient_specific_dose_given', 'interactions_only_from_engine'],
            properties: {
              badge_first_line: { type: 'boolean' },
              renal_numbers_reused_not_recalculated: { type: 'boolean' },
              no_patient_specific_dose_given: { type: 'boolean' },
              interactions_only_from_engine: { type: 'boolean' },
            },
          },
        },
      },
    },
  },
  messages: [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: 'Compose the reply for this exact case payload (all data in-BOT-provided; never augment): ' + JSON.stringify(userPayload) },
  ],
};

return [{ json: { ...first, decision_request_body: requestBody } }];
