import { validateNormalizedDrug } from '../integrations/labels/validation.js';

/** Research-only orchestration, not a clinical decision service. */
const allowed = new Set(['target_drug','current_medications','requested_route','product_criteria']);
function validate(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !allowed.has(k)) || typeof input.target_drug !== 'string' || !input.target_drug.trim() || input.target_drug.length > 200 || !Array.isArray(input.current_medications) || input.current_medications.length > 49 || input.current_medications.some(x => typeof x !== 'string' || !x.trim() || x.length > 200) || (input.requested_route !== undefined && input.requested_route !== null && (typeof input.requested_route !== 'string' || !input.requested_route.trim()))) throw new TypeError('Invalid medication research request');
}

export function createMedicationResearch({ rxnorm, labels, interactions } = {}) {
  if (!rxnorm || typeof rxnorm.normalizeMedicationList !== 'function' || !labels || typeof labels.search !== 'function' || !interactions || typeof interactions.evaluate !== 'function') throw new TypeError('RxNorm, label and interaction services are required');
  async function research(input) {
    validate(input);
    const normalized = await rxnorm.normalizeMedicationList({ target_drug: input.target_drug, current_medications: input.current_medications });
    if (!normalized || !normalized.target_drug || !Array.isArray(normalized.current_medications) || normalized.current_medications.length !== input.current_medications.length) throw new Error('Invalid normalization response');
    const medications = [normalized.target_drug, ...normalized.current_medications];
    if (medications.some(item => !item || item.status !== 'normalized')) {
      return { status: 'identity_unresolved', normalized, unresolved_medications: medications.map((item, index) => ({ role: index === 0 ? 'target' : 'current', index: index === 0 ? null : index - 1, original_input: item?.original_input ?? (index === 0 ? input.target_drug : input.current_medications[index - 1]), status: item?.status ?? 'invalid' })).filter((_, index) => !medications[index] || medications[index].status !== 'normalized'), labeling: null, interactions: null,
        warnings: ['Clarify every medication identity before searching clinical sources. No clinical lookup was performed.'] };
    }
    // These modules discover source candidates only. No patient parameters,
    // clinical advice, AI synthesis, or automatic product selection is supplied.
    // Validate requested versus normalized route before starting either lookup.
    validateNormalizedDrug(normalized.target_drug, input.requested_route ?? null);
    const [labelResult, interactionResult] = await Promise.all([
      labels.search(normalized.target_drug, { requestedRoute: input.requested_route ?? null, ...(input.product_criteria != null ? { productCriteria: input.product_criteria } : {}) }),
      interactions.evaluate({ target_drug: normalized.target_drug, current_medications: normalized.current_medications }),
    ]);
    return { status: 'research_only', normalized, labeling: labelResult, interactions: interactionResult,
      warnings: ['Research candidates are not verified facts or patient-specific recommendations.', 'An authorized pharmacist must review product applicability and source evidence.'] };
  }
  return Object.freeze({ research });
}
