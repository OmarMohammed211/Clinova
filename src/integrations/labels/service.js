import { SourceError, createLabelHttp } from './http.js';
import { createOpenFDAService } from './openfda.js';
import { createDailyMedService } from './dailymed.js';
import { validateNormalizedDrug } from './validation.js';

/** Discovery only: candidate labeling is not verified or clinically applicable. */
export function createDrugLabelService({ httpOptions = {}, openFDAOptions = {}, dailyMedOptions = {}, openFDAService, dailyMedService } = {}) {
  const http = createLabelHttp(httpOptions);
  const fda = openFDAService || createOpenFDAService({ ...openFDAOptions, http });
  const dailyMed = dailyMedService || createDailyMedService({ ...dailyMedOptions, http });
  if (typeof fda.search !== 'function' || typeof dailyMed.search !== 'function') throw new TypeError('Invalid labeling services');
  async function search(normalizedDrug, { requestedRoute = null, includeDailyMed = false } = {}) {
    if (typeof includeDailyMed !== 'boolean') throw new TypeError('includeDailyMed must be boolean');
    const drug = validateNormalizedDrug(normalizedDrug, requestedRoute);
    let openfda;
    try {
      const raw = await fda.search(drug);
      openfda = { ...raw, candidates: raw.candidates.map(candidate => {
        const routes = candidate.routes.map(x => x.trim().toUpperCase());
        const routeMatch = !drug.requestedRoute || !routes.length ? 'unknown' : routes.includes(drug.requestedRoute) ? 'matches_metadata' : 'does_not_match';
        return { ...candidate, route_match: routeMatch, formulation_match: 'unverified' };
      }).sort((a, b) => Number(b.route_match === 'matches_metadata') - Number(a.route_match === 'matches_metadata')) };
    } catch (error) {
      if (!(error instanceof SourceError)) throw error;
      openfda = { source: 'openFDA', status: 'unavailable', error_code: error.code, candidates: [], retrieved_at: null };
    }
    let daily = { source: 'DailyMed', status: 'not_requested', candidates: [], retrieved_at: null };
    // Route-incompatible FDA results alone are not sufficient to stop fallback.
    const viable = openfda.status === 'available' && (!drug.requestedRoute || openfda.candidates.some(c => c.route_match !== 'does_not_match'));
    if (includeDailyMed || !viable) {
      try { daily = await dailyMed.search(drug); }
      catch (error) { if (!(error instanceof SourceError)) throw error; daily = { source: 'DailyMed', status: 'unavailable', error_code: error.code, candidates: [], retrieved_at: null }; }
    }
    return { query: drug, openfda, dailymed: daily,
      sources_used: [openfda, daily].filter(x => x.status !== 'not_requested').map(x => x.source),
      selected_label: null, status: openfda.status === 'available' || daily.status === 'available' ? 'needs_product_review' : openfda.status === 'unavailable' || daily.status === 'unavailable' ? 'source_unavailable' : 'no_results',
      warnings: ['Labels are candidates only; manufacturer, formulation, strength, route and source applicability require pharmacist review.', 'Missing sections or no search results do not prove a fact or interaction is absent.', 'Never infer compatibility or stability from unrelated label content.'] };
  }
  return Object.freeze({ search, dailyMedPage: (normalizedDrug, options = {}) => dailyMed.searchPage(validateNormalizedDrug(normalizedDrug), options), findDailyMedBySetId: id => dailyMed.findBySetId(id), getDailyMedXml: id => dailyMed.getXml(id), clearCache: () => http.clearCache() });
}
