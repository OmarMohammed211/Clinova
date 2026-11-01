// n8n Code node: "Prepare Label Context" (Run Once for All Items)
// Detects whether the winning label came from OpenFDA or DailyMed, extracts
// bounded excerpts of the relevant sections, and carries provenance
// (set ids, versions, urls) required for the database draft insert + snapshot.
const first = $input.first().json;

function clip(text, max) {
  const s = String(text || '');
  if (s.length <= max) return s;
  return s.slice(0, max) + ' …[truncated]';
}

function joinSection(v, max) {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return clip(v.filter(Boolean).join('\n---\n'), max);
  if (typeof v === 'object') return clip(JSON.stringify(v), max);
  return clip(v, max);
}

const rxNormData = $('RxNorm Normalizer').first().json.rxnorm;
const requestedRoute = rxNormData.requested_route;

let source = 'unknown';
let label = { excerpts: {}, brand_names: [], ingredients: [], routes: [], source_reference: '', source_version: '', source_url: 'about:blank' };

if (first.results && Array.isArray(first.results) && first.results.length) {
  source = 'openfda';
  const meta = first.meta || {};
  const openfda0 = first.results[0].openfda || {};
  const setIds = Array.isArray(openfda0.spl_set_id) ? openfda0.spl_set_id.map(String) : [];
  const routes = Array.isArray(openfda0.route) ? openfda0.route.map(String) : [];
  const r0 = first.results[0];
  label = {
    data_type: 'openfda',
    total: Number(meta.results && meta.results.total) || first.results.length,
    fetched_at: new Date().toISOString(),
    records: first.results.map((r) => ({
      set_id: r.set_id ? String(r.set_id) : (Array.isArray(r.openfda && r.openfda.spl_set_id) ? String(r.openfda.spl_set_id[0]) : ''),
      version: String(r.version || ''),
      effective_time: String(r.effective_time || ''),
      manufacturer: Array.isArray(r.openfda && r.openfda.manufacturer_name) ? String(r.openfda.manufacturer_name[0] || '') : '',
      brand_names: Array.isArray(r.openfda && r.openfda.brand_name) ? r.openfda.brand_name.map(String) : [],
      generic_name: Array.isArray(r.openfda && r.openfda.generic_name) ? String(r.openfda.generic_name[0] || '') : '',
      routes: Array.isArray(r.openfda && r.openfda.route) ? r.openfda.route.map(String) : [],
    })),
    excerpts: {
      dosage_and_administration: joinSection(r0.dosage_and_administration, 5000),
      dosage_and_administration_table: joinSection(r0.dosage_and_administration_table, 3000),
      indications_and_usage: joinSection(r0.indications_and_usage, 1500),
      warnings: joinSection(r0.warnings, 2500),
      boxed_warning: joinSection(r0.boxed_warning, 1200),
      contraindications: joinSection(r0.contraindications, 1800),
      drug_interactions: joinSection(r0.drug_interactions, 3000),
      use_in_specific_populations: joinSection(r0.use_in_specific_populations, 5000),
      use_in_specific_populations_table: joinSection(r0.use_in_specific_populations_table, 3000),
      dosage_forms_and_strengths: joinSection(r0.dosage_forms_and_strengths, 2500),
    },
    brand_names: Array.isArray(openfda0.brand_name) ? openfda0.brand_name.map(String).slice(0, 5) : [],
    ingredients: Array.isArray(openfda0.substance_name) ? openfda0.substance_name.map(String).slice(0, 8) : [],
    routes: routes.map((r) => String(r).toUpperCase()),
    source_reference: setIds[0] ? 'OpenFDA/SPL:' + setIds[0] : 'OpenFDA/drug/label:' + r0.id,
    source_version: String(openfda0.version || r0.version || ''),
    source_url: 'https://open.fda.gov/apis/drug/label/',
  };
} else {
  source = 'dailymed';
  // DailyMed search may reach this node as a bare JSON array (single-item HTTP
  // response) or wrapped in { data: [...] }; accept both shapes fail-closed.
  const rows = Array.isArray(first) ? first : (Array.isArray(first.data) ? first.data : []);
  const d0 = rows[0] || {};
  let excerpts = {};
  let doc = {
    set_id: String(d0.set_id || ''),
    title: String(d0.title || ''),
    source_version: String(d0.spl_version || ''),
    published_date: String(d0.published_date || ''),
    document_url: String(d0.source_url || ''),
  };
  try {
    const spl = $('DailyMed SPL Text').first().json;
    excerpts = spl.excerpts || {};
    doc.document_url = doc.document_url || spl.meta_document_url || '';
  } catch (err) {
    excerpts = {};
  }
  label = {
    data_type: 'dailymed',
    total: Number(first.metadata && first.metadata.total_elements) || rows.length,
    fetched_at: new Date().toISOString(),
    records: rows.filter((r) => r && r.set_id).slice(0, 3).map((r) => ({
      set_id: String(r.set_id),
      version: String(r.spl_version || ''),
      effective_time: String(r.published_date || ''),
      manufacturer: '',
      brand_names: [],
      generic_name: doc.title ? String(doc.title) : '',
      routes: [],
    })),
    excerpts,
    brand_names: [],
    ingredients: [],
    routes: [],
    source_reference: doc.set_id ? 'DailyMed/SPL:' + doc.set_id : 'DailyMed/search:' + String(rxNormData.target_generic_name || ''),
    source_version: doc.source_version || '',
    source_url: 'https://dailymed.nlm.nih.gov/dailymed/',
    doc,
  };
}

return [{
  json: {
    ...first,
    rxcui: rxNormData.target_rxcui,
    generic_name: rxNormData.target_generic_name,
    identity_status: rxNormData.target_status,
    requested_route: requestedRoute,
    label,
    label_source: source,
  },
}];
