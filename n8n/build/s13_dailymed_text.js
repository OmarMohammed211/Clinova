// n8n Code node: "DailyMed SPL Text" (Run Once for All Items)
// Pulls the relevant dosing/limit/resource sections from the fetched DailyMed
// SPL XML. Tags stripped; per-section output capped to keep the AI prompt
// bounded. Failures yield empty excerpts instead of blocking the workflow.
const first = $input.first().json;
const xml = String(first.data || '');

function innerTagAround(name) {
  const re = new RegExp('<[^>]*display\\s*=\\s*"[^"]*' + name + '[^"]*"[^>]*>([\\s\\S]*?)</section>', 'i');
  const m = xml.match(re);
  return m ? m[1] : '';
}

function stripTags(s) {
  return String(s || '')
    .replace(/<table[\s\S]*?<\/table>/gi, (t) => ' [TABLE] ' + t.replace(/<tr>/gi, ' | ').replace(/<\/td>|<\/th>/gi, ' ; ').replace(/<[^>]+>/g, ' ') + ' [/TABLE] ')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function section(displayName, max) {
  return stripTags(innerTagAround(displayName)).slice(0, max);
}

const excerpts = {
  dosage_and_administration: section('DOSAGE AND ADMINISTRATION SECTION', 6000),
  indications_and_usage: section('INDICATIONS AND USAGE SECTION', 1500),
  warnings_and_precautions: section('WARNINGS AND PRECAUTIONS', 2500),
  boxed_warning: section('BOXED WARNING SECTION', 1200),
  contraindications: section('CONTRAINDICATIONS SECTION', 1800),
  drug_interactions: section('DRUG INTERACTIONS SECTION', 3000),
  use_in_specific_populations: section('USE IN SPECIFIC POPULATIONS', 6000),
  dosage_forms_and_strengths: section('DOSAGE FORMS AND STRENGTHS SECTION', 2500),
  dosage_forms_composition_packaging: section('DOSAGE FORMS, COMPOSITION AND PACKAGING SECTION', 1200),
};

return [{ json: { ...first, excerpts, xml_available: xml.length > 0 } }];
