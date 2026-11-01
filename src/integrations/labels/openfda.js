import { textArray, validSetId } from './validation.js';
const BASE = 'https://api.fda.gov/drug/label.json';
const sections = ['dosage_and_administration','dosage_and_administration_table','indications_and_usage','warnings','warnings_and_cautions','boxed_warning','contraindications','drug_interactions','use_in_specific_populations','clinical_pharmacology','dosage_forms_and_strengths'];
const esc = text => text.replace(/[\\"]/g, '\\$&');
const validId = id => { try { return validSetId(id); } catch { return null; } };
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);

export function createOpenFDAService({ http, apiKey = process.env.OPENFDA_API_KEY, limit = 25 } = {}) {
  if (!http || typeof http.get !== 'function' || !Number.isInteger(limit) || limit < 1 || limit > 100 || (apiKey !== undefined && apiKey !== '' && (typeof apiKey !== 'string' || apiKey.length > 200))) throw new TypeError('Invalid openFDA configuration');
  async function query(field, term) {
    const url = new URL(BASE); url.searchParams.set('search', `${field}:"${esc(term)}"`); url.searchParams.set('limit', String(limit));
    if (apiKey) url.searchParams.set('api_key', apiKey);
    return http.get(url, { noMatch: body => body?.error?.code === 'NOT_FOUND', parse: body => {
      if (!object(body) || !Array.isArray(body.results) || !object(body.meta?.results) || !Number.isInteger(body.meta.results.total) || body.meta.results.total < body.results.length) throw new Error('invalid');
      const records = body.results.map(row => {
        if (!object(row) || (row.openfda != null && !object(row.openfda))) throw new Error('invalid');
        const openfda = row.openfda ?? {};
        const route = textArray(openfda.route); const generic = textArray(openfda.generic_name);
        const brand = textArray(openfda.brand_name); const rx = textArray(openfda.rxcui);
        const identifiers = [...new Set([...(row.set_id ? [row.set_id] : []), ...textArray(openfda.spl_set_id)].map(validId).filter(Boolean))];
        const outputSections = {};
        for (const section of sections) {
          const value = textArray(row[section]);
          outputSections[section] = value.length ? { status: 'present', value } : { status: 'not_returned', value: null };
        }
        return { source: 'openFDA', set_ids: identifiers, product_id: typeof row.id === 'string' ? row.id : null,
          version: row.version ?? null, effective_time: typeof row.effective_time === 'string' ? row.effective_time : null,
          routes: route, generic_names: generic, brand_names: brand, rxcuis: rx, product_attributes: { ingredients: textArray(openfda.substance_name) }, manufacturer_names: textArray(openfda.manufacturer_name), product_ndcs: textArray(openfda.product_ndc),
          sections: outputSections, raw_label: row, source_url: 'https://open.fda.gov/apis/drug/label/',
          record_source_url: validId(row.id) ? `https://api.fda.gov/drug/label.json?search=id%3A%22${validId(row.id)}%22` : null };
      });
      return { records, total: body.meta.results.total, truncated: body.meta.results.total > records.length, source_last_updated: typeof body.meta.last_updated === 'string' ? body.meta.last_updated : null };
    }});
  }
  async function search(drug) {
    let result = await query('openfda.rxcui', drug.rxcui); let method = 'rxcui';
    if (result.notFound || !result.value.records.length) { result = await query('openfda.generic_name', drug.name); method = 'generic_name'; }
    return { source: 'openFDA', status: result.notFound || !result.value.records.length ? 'no_results' : 'available', search_method: method,
      candidates: result.notFound ? [] : result.value.records, total: result.notFound ? 0 : result.value.total,
      truncated: result.notFound ? false : result.value.truncated, source_last_updated: result.notFound ? null : result.value.source_last_updated, retrieved_at: result.retrievedAt };
  }
  return Object.freeze({ search });
}
