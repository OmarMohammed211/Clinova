/** Conservative metadata comparison. These are categorical evidence states,
 * not calibrated probabilities or clinical approval. No candidate is selected. */
const fields = ['rxcui', 'set_id', 'ndc', 'ingredients', 'strength', 'formulation', 'route', 'manufacturer', 'brand'];
const normalize = x => x.trim().replace(/\s+/g, ' ').toLowerCase();
const routeAliases = { iv: 'intravenous', im: 'intramuscular', po: 'oral', sc: 'subcutaneous' };
const text = x => typeof x === 'string' && x.trim() && x.length <= 200 && !/[\x00-\x1f\x7f]/.test(x);
function list(value, field) {
  if (value == null) return [];
  const items = Array.isArray(value) ? value : [value];
  if (items.some(x => !text(x))) throw new TypeError(`Invalid ${field}`);
  return [...new Set(items.map(x => field === 'route' ? (routeAliases[normalize(x)] ?? normalize(x)) : normalize(x)))].sort();
}
function same(a,b) { return a.length === b.length && a.every((x,i) => x === b[i]); }
function observed(candidate) {
  const a = candidate.product_attributes || {};
  return {
    rxcui: candidate.rxcuis ?? a.rxcuis,
    set_id: candidate.set_ids ?? (candidate.set_id ? [candidate.set_id] : a.set_ids),
    ndc: candidate.product_ndcs ?? a.ndcs,
    ingredients: a.ingredients,
    strength: a.strengths,
    formulation: a.formulations,
    route: candidate.routes ?? a.routes,
    manufacturer: candidate.manufacturer_names ?? a.manufacturers,
    brand: candidate.brand_names ?? a.brands,
  };
}
/** request fields are explicit values; ingredients are a complete set, never a
 * substring match. Source omissions remain unknown. Exact wording only: no
 * strength conversions, synonyms, product equivalence or inferred routes. */
export function matchProductLabels(request, sources) {
  if (!request || typeof request !== 'object' || Array.isArray(request) || Object.keys(request).some(k => !fields.includes(k))) throw new TypeError('Invalid product criteria');
  if (!Array.isArray(sources)) throw new TypeError('Sources must be an array');
  const expected = Object.fromEntries(fields.map(f => [f, list(request[f], f)]));
  if (!expected.ingredients.length) throw new TypeError('Complete active ingredient set is required');
  const required = ['ingredients','strength','formulation','route'];
  const matches = [];
  for (const source of sources) {
    if (!source || !Array.isArray(source.candidates) || !['available','no_results','unavailable','not_requested'].includes(source.status)) throw new TypeError('Invalid source candidates');
    for (const candidate of source.candidates) {
      if (!candidate || typeof candidate !== 'object') throw new TypeError('Invalid label candidate');
      const evidence = observed(candidate), criteria = {};
      for (const field of fields) {
        const actual = list(evidence[field], field);
        const desired = expected[field];
        criteria[field] = !desired.length ? 'not_requested' : !actual.length ? 'unknown' :
          (field === 'ingredients' ? same(desired, actual) : desired.every(x => actual.includes(x))) ? 'match' : 'conflict';
      }
      const conflict = Object.values(criteria).includes('conflict');
      const complete = required.every(f => criteria[f] === 'match') &&
        fields.every(f => !expected[f].length || criteria[f] === 'match');
      matches.push({ source: source.source, candidate, criteria, confidence: conflict ? 'conflicting' : complete ? 'metadata_match_unverified' : 'insufficient_metadata',
        source_retrieved_at: source.retrieved_at ?? null, verification_status: 'unverified' });
    }
  }
  const supported = matches.filter(x => x.confidence === 'metadata_match_unverified');
  const incompleteSearch = sources.some(s => s.status === 'unavailable' || s.truncated === true);
  return { status: !matches.length ? (sources.some(s => s.status === 'unavailable') ? 'source_unavailable' : 'no_results') :
      supported.length === 1 && !incompleteSearch && matches.every(m => m === supported[0] || m.confidence === 'conflicting') ? 'product_review_required' : 'clarification_required',
    matches, selected_label: null, incomplete_search: incompleteSearch,
    warnings: ['Metadata matches are not clinical validation. No label is selected automatically.', 'Unknown, conflicting or truncated results require clarification or source review.'] };
}
