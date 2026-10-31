const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const routes = Object.freeze({ PO: 'ORAL', ORAL: 'ORAL', IV: 'INTRAVENOUS', INTRAVENOUS: 'INTRAVENOUS', IM: 'INTRAMUSCULAR', INTRAMUSCULAR: 'INTRAMUSCULAR', SC: 'SUBCUTANEOUS', SUBCUTANEOUS: 'SUBCUTANEOUS', TOPICAL: 'TOPICAL', RECTAL: 'RECTAL', OPHTHALMIC: 'OPHTHALMIC', OTIC: 'OTIC', NASAL: 'NASAL', VAGINAL: 'VAGINAL', SUBLINGUAL: 'SUBLINGUAL', BUCCAL: 'BUCCAL', TRANSDERMAL: 'TRANSDERMAL' });
export function validateNormalizedDrug(drug, requestedRoute = null) {
  if (!drug || typeof drug !== 'object' || Array.isArray(drug) || drug.status !== 'normalized' || typeof drug.rxcui !== 'string' || !/^\d{1,20}$/.test(drug.rxcui) || typeof drug.normalized_name !== 'string' || !drug.normalized_name.trim() || drug.normalized_name.length > 200 || /[\x00-\x1f\x7f]/.test(drug.normalized_name)) throw new TypeError('A normalized RxNorm drug identity is required');
  if (requestedRoute !== null && (typeof requestedRoute !== 'string' || !routes[requestedRoute.trim().toUpperCase()])) throw new TypeError('Unsupported requested route');
  const route = requestedRoute === null ? null : routes[requestedRoute.trim().toUpperCase()];
  if (drug.route !== null && drug.route !== undefined) {
    if (typeof drug.route !== 'string' || !routes[drug.route.trim().toUpperCase()]) throw new TypeError('Unsupported normalized route');
    if (route && route !== routes[drug.route.trim().toUpperCase()]) throw new TypeError('Requested route conflicts with normalized product route');
  }
  return { rxcui: drug.rxcui, name: drug.normalized_name.trim(), requestedRoute: route, normalizedRoute: drug.route ? routes[drug.route.trim().toUpperCase()] : null, identityLevel: drug.identity_level ?? 'unknown' };
}
export function validSetId(setid) {
  if (typeof setid !== 'string' || !UUID.test(setid)) throw new TypeError('Valid SPL set ID required');
  return setid.toLowerCase();
}
export function textArray(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some(x => typeof x !== 'string')) throw new TypeError('Invalid labeling field');
  return value;
}
