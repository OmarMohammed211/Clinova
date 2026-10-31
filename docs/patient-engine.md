# Patient extraction and renal calculations

**Not clinically validated or connected to Telegram/n8n. Do not use real patient information until clinical, privacy, security and provider-contract reviews are complete.** No dose recommendations are generated. The modules are separate: the AI is never asked to calculate, and extracted facts are not automatically passed into calculations.

## Multi-message patient extraction

`src/patient/extraction.js` accepts messages shaped `{ id: string, text: string }` in one `createPatientExtractionSession` per authenticated chat **and patient case**. Caller-owned session routing must prevent cross-patient mixing. The session keeps at most 30 messages/20,000 characters in memory; duplicate message IDs are idempotent if text matches and rejected if it differs. `clear()` discards the messages from the session. There is no database persistence, durable session store, Telegram webhook or identity verification yet. A change while extraction is running rejects the stale result; callers must also check the session revision during any later review.

An injectable extractor returns structured observations. `src/integrations/openai-patient-extractor.js` provides an optional OpenAI adapter using structured JSON output; the model and server-side API key are supplied by the caller or read from `OPENAI_EXTRACTION_MODEL` and `OPENAI_API_KEY` environment variables. It requires `allowExternalProcessing: true` as an explicit programming guard, not proof of user consent or a legal basis. It has a timeout, does not log inputs or provider errors, and does not retry. Before using it with patient data, assess consent, data minimization, retention, agreements, regulatory requirements and provider terms. Never commit or log credentials, messages, source quotes or patient data.

Every observation needs a literal value and matching quotation from a real message ID. Numeric fields also require explicit matching units: years, kg, cm, mg/dL or µmol/L. No unit conversion, default normal status, demographic inference or mathematical calculation is performed by the AI. The engine validates structure, units and quote provenance, retains citations and original text, sets conflicting singleton values to null, and flags unknown categorical terms. Empty allergy and medication lists do **not** mean none; an explicitly reported absence has separate status. Medication lists must be reconciled, including stopped medications. The model may omit, misinterpret or misattribute information even if a quote matches, including negations, family history, instructions or hypothetical cases. Evidence validation cannot establish semantic correctness. All output remains `unverified_ai_extraction` and must be reviewed and confirmed by an authorized pharmacist before use; the current application has no such review interface. Do not rely on the model to resolve conflicts.

No extracted sex is automatically used as `equation_sex`; equation applicability must be selected and documented by the clinician. Conflicts must be resolved by a clinician, not by selecting the last message. The modules do not authenticate a caller or verify a professional role; implement these controls and audit review in the integration layer.

## Deterministic renal estimates

`calculatePatientRenal(patient, options)` in `src/calculations/patient-renal.js` runs JavaScript only. The caller must supply reviewed values, explicit equation sex (`male` or `female`), `clinician_confirmed: true`, and an explicit `weight_policy` including `method` (`actual`, `ideal`, `adjusted`, or `clinician_selected`) and `reason`. A custom method also requires `selected_weight_kg`. The boolean is an application-level assertion, not authentication. It is not a dosing recommendation.

For adult non-pregnant patients without dialysis and with explicitly stable renal function, it calculates when required inputs are available:

- Devine IBW: base 50 kg (male equation) or 45.5 kg (female equation), plus 2.3 kg per inch above 5 feet. For height below 152.4 cm, this implementation refuses to extrapolate and asks for a separately validated method; it does not cap or assume height.
- Adjusted body weight: IBW + 0.4 × (actual weight − IBW). This is a calculation, not a default choice or endorsement for an individual patient. If actual weight is below IBW, a warning is emitted. The policy never selects an adjusted or ideal weight automatically.
- Cockcroft–Gault CrCl using the selected weight and explicitly reported creatinine. The unrounded selected weight and reason are returned.
- Race-free CKD-EPI 2021 creatinine eGFR indexed to 1.73 m². A clinician-confirmed `body_surface_area_m2` input is used if supplied; otherwise, when actual weight and height are present, Mosteller BSA = √(height cm × actual weight kg / 3600). Absolute eGFR = indexed eGFR × BSA / 1.73. The returned BSA method identifies which value was used. This de-indexed estimate remains distinct from Cockcroft–Gault. Intermediate values are not rounded; display results are rounded independently.

Creatinine must include a unit. µmol/L (also `umol/L` or `μmol/L`) is converted to mg/dL by dividing by 88.4; mg/dL is used as reported. Unit is never inferred by magnitude. Original and unrounded converted values are included. Clinical suitability of the equations, sex selection, body size, actual versus selected weight, laboratory assay and the chosen weight policy must be reviewed. Estimates may be misleading in many settings, including unusual body composition.

The engine returns `requires_confirmation` without numerical estimates when confirmation is absent. It returns `special_population` without adult estimates for age under 18, pregnancy, explicitly unstable or non-steady-state renal function, or each of HD, CRRT and PD. Age 140 or greater is unsupported by this combined pathway. Unknown pregnancy, renal stability or dialysis status blocks estimates rather than assuming normal. Other missing parameters yield `incomplete`; independent estimates may still be returned when their inputs are explicit. Missing height never generates IBW, adjusted weight or a Mosteller BSA, though an explicit clinician-confirmed BSA can still be used; an explicitly selected actual weight can still support a CrCl estimate, not a dose recommendation. Invalid numeric values or units throw `InputError` rather than being coerced.

References for review: Devine, *Gentamicin Therapy*, Drug Intelligence & Clinical Pharmacy 1974;8:650–655; Cockcroft–Gault, https://doi.org/10.1159/000180580; CKD-EPI 2021, https://www.kidney.org/ckd-epi-creatinine-equation-2021; Mosteller BSA, https://doi.org/10.1056/NEJM198710223171717. Independent institutional and clinical review remains required before use.

## Example with synthetic data

```js
import { calculatePatientRenal } from './src/calculations/patient-renal.js';
const result = calculatePatientRenal({
  age_years: 50, weight_kg: 70, height_cm: 170,
  scr: { value: 1, unit: 'mg/dL' },
  pregnancy_status: 'not_pregnant', renal_function_stability: 'stable', dialysis_status: 'none',
}, {
  clinician_confirmed: true, equation_sex: 'male',
  weight_policy: { method: 'actual', reason: 'Synthetic example only' },
});
```

`npm test` runs fixture-based unit tests. The OpenAI adapter is tested with mocked responses; it has not been verified against a live OpenAI account. Formula tests do not establish clinical validation.
