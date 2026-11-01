import { renderSafetyStatus } from './response.js';

/** Research-only status orchestration. Does not accept AI-generated response
 * text and never emits a clinical assessment or prescribing recommendation. */
export function createSafetyAssessment({ research } = {}) {
  if (!research || typeof research.research !== 'function') throw new TypeError('Medication research service is required');
  return Object.freeze({
    async assess(input) {
      if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.medication_list_complete !== 'boolean') throw new TypeError('Explicit medication list reconciliation status is required');
      if (!input.medication_list_complete) return { ...renderSafetyStatus(), reason: 'medication_reconciliation_required' };
      const { medication_list_complete: _, ...researchInput } = input;
      const result = await research.research(researchInput);
      return { ...renderSafetyStatus(result), reason: result.status, unresolved_count: Array.isArray(result.unresolved_medications) ? result.unresolved_medications.length : 0, unresolved_medications: Array.isArray(result.unresolved_medications) ? result.unresolved_medications.map(({role,index,status}) => ({role,index,status})) : [] };
    },
  });
}
