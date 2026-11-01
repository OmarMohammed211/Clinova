// n8n Code node: "Identify Correction Drug" (Run Once for All Items)
// RxNorm identity for the corrected drug. Exact match only; approximate
// candidates are shown for pharmacist confirmation when exact fails.
const first = $input.first().json;

const BASE = 'https://rxnav.nlm.nih.gov/REST/';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function httpJson(url, attempts = 3) {
  let lastError = null;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) await sleep(150 * Math.pow(2, attempt - 1));
    try {
      return await this.helpers.httpRequest({ method: 'GET', url, json: true, timeout: 8000 });
    } catch (err) {
      lastError = err;
      const status = Number((err && (err.status || err.statusCode || (err.response && err.response.status))) || 0);
      if (!(status === 429 || status >= 500 || status === 0)) break;
    }
  }
  throw new Error(String((lastError && lastError.message) || lastError));
}
function validRxcui(v) { return typeof v === 'string' && /^[0-9]{1,20}$/.test(v); }

let result = {
  original_input: String(first.medications.target_drug || ''),
  rxcui: '', generic_name: '', status: 'missing_input', candidates: [], message: '',
};
const name = String(first.medications.target_drug || '').trim();

if (name) {
  try {
    const exact = await httpJson.call(this, BASE + 'rxcui.json?name=' + encodeURIComponent(name) + '&allsrc=1&search=1');
    const ids = (exact && exact.idGroup && Array.isArray(exact.idGroup.rxnormId)) ? exact.idGroup.rxnormId.filter(validRxcui) : [];
    if (ids.length === 1) {
      const props = await httpJson.call(this, BASE + 'rxcui/' + ids[0] + '/properties.json');
      const p = (props && props.properties) || {};
      result = {
        original_input: name,
        rxcui: ids[0],
        generic_name: String(p.name || name).toLowerCase(),
        status: 'normalized',
        term_type: p.tty || 'unknown',
        candidates: [],
        source_reference: 'RxNorm/RxCUI ' + ids[0],
        message: '',
      };
    } else if (ids.length > 1) {
      result.status = 'ambiguous';
      result.message = 'Exact lookup returned ' + ids.length + ' ids.';
      result.candidates = ids.map((id) => ({ rxcui: id, name }));
    } else {
      try {
        const approx = await httpJson.call(this, BASE + 'approximateTerm.json?term=' + encodeURIComponent(name) + '&maxEntries=10&option=1');
        const cands = (approx && approx.approximateGroup && Array.isArray(approx.approximateGroup.candidate)) ? approx.approximateGroup.candidate.filter((c) => validRxcui(c.rxcui)).slice(0, 10) : [];
        if (cands.length === 0) { result.status = 'not_found'; result.message = 'No exact id and no approximate candidates.'; }
        else { result.status = 'ambiguous'; result.message = 'Approximate candidates require pharmacist confirmation.'; result.candidates = cands.map((c) => ({ rxcui: String(c.rxcui), name: String(c.name || ''), score: Number(c.score) || 0 })); }
      } catch (err) {
        result.status = 'api_error';
        result.message = 'RxNorm approximate lookup failed: ' + err.message;
      }
    }
  } catch (err) {
    result.status = 'api_error';
    result.message = 'RxNorm exact lookup failed: ' + err.message;
  }
} else if (first.pharmacist_correction_text) {
  result.status = 'not_found';
  result.message = 'The correction does not name a drug; name the drug in the correction text.';
}

return [{ json: { ...first, correction_drug: result } }];
