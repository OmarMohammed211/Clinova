import { validSetId } from './validation.js';
const BASE = 'https://dailymed.nlm.nih.gov/dailymed/services/v2/';
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);

export function createDailyMedService({ http, pageSize = 25 } = {}) {
  if (!http || typeof http.get !== 'function' || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) throw new TypeError('Invalid DailyMed configuration');
  async function list(filters, page = 1) {
    if (!Number.isInteger(page) || page < 1 || page > 10000) throw new TypeError('Invalid DailyMed page');
    const url = new URL('spls.json', BASE); for (const [k, v] of Object.entries(filters)) url.searchParams.set(k, v);
    url.searchParams.set('pagesize', String(pageSize)); url.searchParams.set('page', String(page));
    const result = await http.get(url, { parse: body => {
      if (!object(body) || !Array.isArray(body.data) || !object(body.metadata)) throw new Error('invalid');
      const total = Number(body.metadata.total_elements), pages = Number(body.metadata.total_pages);
      if (!Number.isInteger(total) || total < body.data.length || !Number.isInteger(pages) || pages < 0) throw new Error('invalid');
      const candidates = body.data.map(row => {
        if (!object(row) || typeof row.title !== 'string' || !row.title.trim()) throw new Error('invalid');
        const setid = validSetId(row.setid);
        return { source: 'DailyMed', set_id: setid, title: row.title, source_version: row.spl_version ?? null,
          published_date: row.published_date ?? null, source_url: `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/${setid}.xml`,
          route_match: 'unknown', formulation_match: 'unverified', raw_metadata: row };
      });
      return { candidates, total, page, total_pages: pages, truncated: pages > 1, source_last_updated: typeof body.metadata.db_published_date === 'string' ? body.metadata.db_published_date : null };
    }});
    return { source: 'DailyMed', status: result.value.candidates.length ? 'available' : 'no_results', ...result.value, retrieved_at: result.retrievedAt };
  }
  async function search(drug) {
    let result = await list({ rxcui: drug.rxcui }); let method = 'rxcui';
    if (result.status === 'no_results') { result = await list({ drug_name: drug.name }); method = 'drug_name'; }
    return { ...result, search_method: method };
  }
  async function searchPage(drug, { page = 1, mode = 'rxcui' } = {}) {
    if (!drug || typeof drug.rxcui !== 'string' || !/^\d{1,20}$/.test(drug.rxcui) || typeof drug.name !== 'string' || !drug.name || drug.name.length > 200 || !['rxcui', 'drug_name'].includes(mode)) throw new TypeError('Invalid DailyMed search');
    return { ...await list(mode === 'rxcui' ? { rxcui: drug.rxcui } : { drug_name: drug.name }, page), search_method: mode };
  }
  async function findBySetId(setid) { return list({ setid: validSetId(setid) }); }
  async function getXml(setid) {
    const id = validSetId(setid); const url = new URL(`spls/${id}.xml`, BASE);
    const result = await http.get(url, { format: 'xml', parse: text => {
      if (typeof text !== 'string' || !/<(?:[\w.-]+:)?document(?:\s|>)/i.test(text)) throw new Error('invalid');
      return text; // Raw XML only; never resolve entities or external references.
    }});
    return { source: 'DailyMed', status: result.notFound ? 'no_results' : 'available', set_id: id,
      source_url: url.toString(), retrieved_at: result.retrievedAt, raw_xml: result.value };
  }
  return Object.freeze({ search, searchPage, findBySetId, getXml });
}
