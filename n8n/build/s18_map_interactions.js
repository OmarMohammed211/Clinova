// n8n Code node: "Map Interaction Results" (Run Once for All Items)
// Normalizes the drug_interactions query with the repo engine's fail-closed
// contract: provider verification is demoted to a claim; the workflow only
// ever reports verification_status 'unverified' and never invents grades.
const first = $input.first().json;
const pairs = $('RxNorm Normalizer').first().json.interactions.pairs;

let rows = null;
let dbError = '';
if (first && first.error !== undefined) {
  dbError = String((first.error && (first.error.message || JSON.stringify(first.error))) || 'HTTP request failed');
} else if (first && first.data !== undefined && first.data !== null) {
  const body = typeof first.data === 'string' ? first.data : JSON.stringify(first.data);
  try {
    const parsed = JSON.parse(body);
    rows = Array.isArray(parsed) ? parsed : ((parsed && typeof parsed === 'object' && parsed.message) ? null : (parsed ? [parsed] : null));
    if (!Array.isArray(rows) && parsed && parsed.message) dbError = String(parsed.message) + (parsed.code ? ' (' + parsed.code + ')' : '');
  } catch (err) {
    dbError = 'Supabase response was not JSON: ' + String((err && err.message) || err);
  }
}

const foundByKey = new Map();
if (Array.isArray(rows)) {
  for (const row of rows) {
    if (!row || !row.drug_a_rxcui || !row.drug_b_rxcui) continue;
    foundByKey.set(row.drug_a_rxcui + '|' + row.drug_b_rxcui, row);
  }
}

const resultPairs = pairs.map((p) => {
  const row = foundByKey.get(p.drug_a_rxcui + '|' + p.drug_b_rxcui) || null;
  let status = 'data_unavailable';
  let interactions = [];
  let detail = '';
  if (row && !dbError) {
    status = 'interaction_found';
    interactions = [{
      source: row.source || '',
      source_reference: row.source_reference || '',
      source_verification_claim: row.verification_status || 'unknown',
      verification_status: 'unverified',
      severity: row.severity || null,
      lexi_grade_claim: row.lexi_grade || null,
      lexi_grade_visibility_note: 'Grades are only surfaced once the pharmacist reviews the underlying record; the chat bot never declares a grade by itself.',
      mechanism: row.mechanism || null,
      clinical_management: row.clinical_management || null,
      version: row.version,
    }];
  } else if (dbError) {
    status = 'data_unavailable';
    detail = dbError;
  } else {
    status = 'no_interaction_identified_in_available_sources';
    detail = 'No stored interaction record for this exact pair; absence in the local table is NOT clinical proof of safety.';
  }
  return {
    drug_a: { rxcui: p.drug_a_rxcui, name: p.drug_a_name },
    drug_b: { rxcui: p.drug_b_rxcui, name: p.drug_b_name },
    status,
    interactions,
    detail,
  };
});

const foundCount = resultPairs.filter((p) => p.status === 'interaction_found').length;
const unavailableCount = resultPairs.filter((p) => p.status === 'data_unavailable').length;
const priorContext = $('Prepare Clinical Context').first().json;

return [{
  json: {
    ...priorContext,
    ...first,
    clinical_context: priorContext.clinical_context,
    interactions_result: {
      engine: 'clinova_pair_lookup_v1',
      pairs: resultPairs,
      summary: {
        pairs_checked: resultPairs.length,
        pairs_found: foundCount,
        pairs_unavailable: unavailableCount,
        db_error: dbError,
        verification_note: 'All entries reported here are unverified until a pharmacist confirms the underlying draft via the explicit confirmation RPC.',
      },
    },
  },
}];
