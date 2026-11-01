// n8n Code node: "RxNorm Normalizer" (Run Once for All Items)
// Port of src/integrations/rxnorm-service.js semantics adapted to n8n:
//  - exact RxNorm id lookup first; approximate-term fallback only as
//    candidates (never auto-selects an approximate match for the target drug)
//  - IN/MIN concept expansion, supported TTYs SCD/SBD etc.
//  - 3 attempts with exponential backoff on 429/5xx/timeouts
//  - route/acute form inferred only from an explicit dose-form whitelist
// The FIRST approximate candidate is intentionally NOT auto-selected; when the
// exact lookup fails, the target requires pharmacist confirmation.
const first = $input.first().json;
const routerData = first;

const BASE = 'https://rxnav.nlm.nih.gov/REST/';

const ROUTE_FROM_FORM = {
  'oral tablet': 'oral',
  'oral tablet delayed release': 'oral',
  'oral capsule': 'oral',
  'oral capsule delayed release': 'oral',
  'oral solution': 'oral',
  'oral suspension': 'oral',
  'oral syrup': 'oral',
  'oral powder': 'oral',
  'injectable solution': 'intravenous',
  'intravenous solution': 'intravenous',
  'injectable powder for injection': 'intramuscular_or_intravenous_unknown',
  'intramuscular solution': 'intramuscular',
  'subcutaneous solution': 'subcutaneous',
  'transdermal patch': 'transdermal',
  'ophthalmic solution': 'ophthalmic',
  'otic solution': 'otic',
  'nasal solution': 'nasal',
  'rectal suppository': 'rectal',
  'vaginal cream': 'vaginal',
  'sublingual tablet': 'sublingual',
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function httpJson(url, attempts = 3) {
  let lastError = null;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) {
      await sleep(150 * Math.pow(2, attempt - 1));
    }
    try {
      return await this.helpers.httpRequest({
        method: 'GET',
        url,
        json: true,
        timeout: 8000,
      });
    } catch (err) {
      lastError = err;
      const status = Number((err && (err.status || err.statusCode || (err.response && err.response.status))) || 0);
      const retryable = status === 429 || status >= 500 || status === 0;
      if (!retryable) break;
    }
  }
  const e = new Error(String((lastError && lastError.message) || lastError));
  e.__lastStatus = (lastError && (lastError.status || lastError.statusCode)) || 0;
  throw e;
}

function validRxcui(v) {
  return typeof v === 'string' && /^[0-9]{1,20}$/.test(v);
}

function conceptGroups(res) {
  return (res && res.relatedGroup && Array.isArray(res.relatedGroup.conceptGroup)) ? res.relatedGroup.conceptGroup : [];
}

function pickConcept(group) {
  const list = (group && Array.isArray(group.conceptProperties)) ? group.conceptProperties : [];
  return list.length ? list[0] : null;
}

async function normalize(value, { allowApproximate } = { allowApproximate: true }) {
  const name = String(value || '').trim();
  const result = {
    original_input: name,
    normalized_name: '',
    rxcui: '',
    generic_name: '',
    ingredients: [],
    term_type: '',
    brand_name: '',
    route: '',
    dosage_form: '',
    status: 'not_filled',
    candidates: [],
    match_method: '',
    message: '',
    source_reference: '',
  };
  if (!name) {
    result.status = 'empty_input';
    return result;
  }
  if (name.length > 120) {
    result.status = 'invalid_input';
    result.message = 'Drug name too long for a single medication.';
    return result;
  }
  // 1) Exact lookup
  let exact = null;
  let approx = null;
  try {
    exact = await httpJson.call(this, BASE + 'rxcui.json?name=' + encodeURIComponent(name) + '&allsrc=1&search=1');
  } catch (err) {
    result.status = 'api_error';
    result.message = 'RxNorm API error: ' + err.message;
    return result;
  }
  const exactIds = (exact && exact.idGroup && Array.isArray(exact.idGroup.rxnormId)) ? exact.idGroup.rxnormId.filter(validRxcui) : [];
  if (exactIds.length === 1) {
    // Resolve concept
    try {
      const props = await httpJson.call(this, BASE + 'rxcui/' + exactIds[0] + '/properties.json');
      const p = (props && props.properties) || {};
      result.rxcui = exactIds[0];
      result.normalized_name = String(p.name || name).toLowerCase();
      result.generic_name = result.normalized_name;
      result.term_type = p.tty || 'unknown';
      result.status = 'normalized';
      result.match_method = 'exact';
      result.source_reference = 'RxNorm/RxCUI ' + exactIds[0];
      const fill = await expand.call(this, result, name, exactIds[0], exactIds[0]);
      return fill;
    } catch (err) {
      result.status = 'api_error';
      result.message = 'RxNorm API error while resolving properties: ' + err.message;
      return result;
    }
  }
  if (exactIds.length > 1) {
    result.status = 'ambiguous';
    result.message = 'Exact lookup returned ' + exactIds.length + ' RxNorm ids; pharmacist must pick one.';
    result.candidates = exactIds.map((id) => ({ rxcui: id, name: name }));
    result.match_method = 'exact_multiple';
    return result;
  }
  // 2) Approximate fallback: candidates only, no auto-selection
  if (!allowApproximate) {
    result.status = 'not_found';
    return result;
  }
  try {
    approx = await httpJson.call(this, BASE + 'approximateTerm.json?term=' + encodeURIComponent(name) + '&maxEntries=10&option=1');
  } catch (err) {
    result.status = 'api_error';
    result.message = 'RxNorm API error: ' + err.message;
    return result;
  }
  const cands = (approx && approx.approximateGroup && Array.isArray(approx.approximateGroup.candidate)) ? approx.approximateGroup.candidate : [];
  const cleaned = cands
    .filter((c) => validRxcui(c.rxcui))
    .slice(0, 10)
    .map((c) => ({ rxcui: String(c.rxcui), name: String(c.name || ''), score: Number(c.score) || 0, rank: Number(c.rank) || 0 }));
  if (cleaned.length === 0) {
    result.status = 'not_found';
    result.message = 'No exact RxNorm id: no approximate match found.';
    return result;
  }
  result.status = 'ambiguous';
  result.message = 'No exact RxNorm id. Approximate candidates below; identity requires confirmation.';
  result.candidates = cleaned;
  result.match_method = 'approximate';
  return result;
}

async function expand(result, originalName, rxcui, identityRxcui) {
  // related for identity level, dose form, brand & ingredients
  const relatedUrl = BASE + 'rxcui/' + rxcui + '/related.json?rela=&tty=IN+MIN+%20SBD%20SCD';
  let groupList = [];
  try {
    const related = await httpJson.call(this, BASE + 'rxcui/' + rxcui + '/related.json?tty=IN%20MIN%20SBD%20SCD');
    groupList = conceptGroups(related);
  } catch (err) {
    result.message = (result.message ? result.message + '; ' : '') + 'related lookup failed: ' + err.message;
  }
  const inGroup = groupList.filter((g) => g.tty === 'IN' && gather(g.conceptProperties).length).reduce((acc, g) => acc.concat(gather(g.conceptProperties)), []);
  const minGroup = groupList.filter((g) => g.tty === 'MIN' && gather(g.conceptProperties).length).reduce((acc, g) => acc.concat(gather(g.conceptProperties)), []);
  const sbdGroup = groupList.filter((g) => g.tty === 'SBD' && gather(g.conceptProperties).length).reduce((acc, g) => acc.concat(gather(g.conceptProperties)), []);
  const scdGroup = groupList.filter((g) => g.tty === 'SCD' && gather(g.conceptProperties).length).reduce((acc, g) => acc.concat(gather(g.conceptProperties)), []);
  function gather(v) { return Array.isArray(v) ? v : []; }

  result.ingredients = (inGroup || []).map((c) => ({ rxcui: String(c.rxcui), name: String(c.name).toLowerCase(), term_type: 'IN' }));
  if (result.term_type === 'IN') {
    result.identity_level = 'ingredient';
  } else if (result.term_type === 'MIN' && inGroup.length >= 2) {
    result.identity_level = 'combination_ingredient';
    if (result.ingredients.length >= 2) {
      result.normalized_name = result.ingredients.map((i) => i.name).join(' / ');
      result.generic_name = result.normalized_name;
    }
  } else if (['SBD', 'BN'].includes(result.term_type)) {
    result.identity_level = 'product';
    result.candidates = sbdGroup.map((c) => ({ rxcui: String(c.rxcui), name: String(c.name).toLowerCase() }));
    const byBrand = scdGroup.find((c) => String(c.name).toLowerCase() === String(result.normalized_name).toLowerCase());
    if (byBrand) {
      result.normalized_name = String(byBrand.name).toLowerCase();
      result.generic_name = result.normalized_name;
      result.rxcui = String(byBrand.rxcui);
      result.term_type = 'SCD';
    } else {
      result.normalized_name = String(inGroup[0]?.name || originalName).toLowerCase();
      result.generic_name = result.normalized_name;
    }
    // Brand name from properties input
    result.brand_name = originalName.toLowerCase().replace(/[^a-z0-9 /-]/g, '') === result.normalized_name ? '' : String(originalName).toLowerCase();
  } else {
    result.identity_level = 'ingredient';
  }
  // Route inference only via explicit dose-form name whitelist.
  const form = String(((identityRxcui && (inGroup[0] || minGroup[0]) || {}).name || '') || '').toLowerCase();
  result.dosage_form = form;
  result.route = ROUTE_FROM_FORM[form] || '';
  result.clinical_identity_confirmed = false;
  return result;
}

// --- normalize target drug + current medications ---
const medsRaw = (routerData.medications && routerData.medications.target_drug) ? [routerData.medications.target_drug] : [];
const currentsRaw = Array.isArray(routerData.medications && routerData.medications.current_medications) ? routerData.medications.current_medications.slice(0, 10) : [];
const allNames = medsRaw.concat(currentsRaw);

const targets = [];
const currents = [];
const unresolved = [];
let apiErrorEncountered = false;

for (let i = 0; i < allNames.length; i++) {
  const name = String(allNames[i] || '').trim();
  if (!name) { continue; }
  const isCurrent = i > 0;
  let normalized = null;
  try {
    normalized = await normalize.call(this, name);
  } catch (err) {
    normalized = { original_input: name, rxcui: '', status: 'api_error', message: String(err.message || err), candidates: [] };
  }
  if (normalized.status === 'api_error') apiErrorEncountered = true;
  if (isCurrent) {
    currents.push(normalized);
  } else {
    targets.push(normalized);
  }
}

const target = targets[0] || { original_input: '', rxcui: '', status: 'missing_input', candidates: [], message: 'No target drug was extracted from the message.' };
const currentOk = currents.filter((c) => c.status === 'normalized');
const unresolvedCurrents = currents.filter((c) => c.status !== 'normalized').map((c) => ({ name: c.original_input, status: c.status, message: c.message || '' }));

// request-route mapping (for FDA route filter + conflict check)
const requestedRouteRaw = String((routerData.medications && routerData.medications.requested_route) || 'unspecified');
const ROUTE_FILTER = { IV: 'INTRAVENOUS', IM: 'INTRAMUSCULAR', PO: 'ORAL', SC: 'SUBCUTANEOUS' };

const requestedRoute = Object.prototype.hasOwnProperty.call(ROUTE_FILTER, requestedRouteRaw) ? requestedRouteRaw : 'unspecified';

// FDA + DailyMed URLs (keep encoding local so HTTP nodes just render strings)
const keyRaw = (() => {
  try { if ($env) return $env.OPENFDA_API_KEY || ''; } catch (err) { /* env access blocked */ }
  try { return process.env.OPENFDA_API_KEY || ''; } catch (err) { return ''; }
})();
const keyEnv = keyRaw ? String(keyRaw).trim() : '';
function fdaSearchExpr(field, term) {
  return 'https://api.fda.gov/drug/label.json?search=' + encodeURIComponent(field + ':"' + term + '"') + '&limit=3' + (keyEnv ? '&api_key=' + encodeURIComponent(keyEnv) : '');
}
const genericName = String(target.normalized_name || '').trim();
const fdaPrimaryUrl = target.rxcui
  ? fdaSearchExpr('openfda.rxcui', target.rxcui)
  : (genericName ? fdaSearchExpr('openfda.generic_name', genericName) : '');
const fdaFallbackUrl = genericName ? fdaSearchExpr('openfda.generic_name', genericName) : '';
const dailymedUrl = genericName
  ? 'https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json?' + (target.rxcui ? 'rxcui=' + encodeURIComponent(target.rxcui) : 'drug_name=' + encodeURIComponent(genericName)) + '&pagesize=3&page=1'
  : '';

// Pair enumeration over target + normalized current meds (identical ordering
// rule to the migration check drug_a_rxcui < drug_b_rxcui raises).
const pairObjects = [];
const medsById = [{ name: genericName, rxcui: String(target.rxcui || '') }].concat(currentOk.map((c) => ({ name: c.normalized_name, rxcui: String(c.rxcui) })));
const seenRxcui = new Set();
const deduped = medsById.filter((m) => m.rxcui && !seenRxcui.has(m.rxcui) && seenRxcui.add(m.rxcui));
for (let a = 0; a < deduped.length; a++) {
  for (let b = a + 1; b < deduped.length; b++) {
    let firstPair = deduped[a];
    let secondPair = deduped[b];
    if (String(firstPair.rxcui) > String(secondPair.rxcui)) {
      const t = firstPair; firstPair = secondPair; secondPair = t;
    }
    pairObjects.push({
      drug_a_rxcui: String(firstPair.rxcui),
      drug_b_rxcui: String(secondPair.rxcui),
      drug_a_name: String(firstPair.name),
      drug_b_name: String(secondPair.name),
    });
  }
}
if (pairObjects.length > 45) {
  pairObjects.length = 45;
}
const orFilter = pairObjects.length
  ? pairObjects.map((p) => 'and(drug_a_rxcui.eq.' + p.drug_a_rxcui + ',drug_b_rxcui.eq.' + p.drug_b_rxcui + ')').join(',')
  : '';

return [{
  json: {
    ...first,
    rxnorm: {
      target,
      current_medications: currents,
      normalized_current_medications: currentOk,
      unresolved_current_medications: unresolvedCurrents,
      api_error_encountered: apiErrorEncountered,
      target_rxcui: String(target.rxcui || ''),
      target_generic_name: genericName,
      target_status: target.status,
      target_message: target.message || '',
      target_candidates: target.candidates || [],
      requested_route: requestedRoute,
      route_filter: requestedRoute === 'unspecified' ? '' : ROUTE_FILTER[requestedRoute],
      clinical_identity_confirmed: false,
    },
    openfda_url_primary: fdaPrimaryUrl,
    openfda_url_generic: fdaFallbackUrl,
    dailymed_url: dailymedUrl,
    interactions: {
      pairs: pairObjects,
      or_filter_raw: orFilter,
      pair_count: pairObjects.length,
    },
  },
}];
