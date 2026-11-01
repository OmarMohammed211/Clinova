// n8n Code node: "Build Label Gap Reply" (Run Once for All Items)
// Both OpenFDA and DailyMed (or their permissions) produced no usable label
// sections, or the structuring output failed validation. Fail closed: nothing
// gets inserted and no monograph is composed.
const first = $input.first().json;
const base = $('Decode Incoming Update').first().json;
const rxNormData = first.rxnorm || {};

const detail = String(first.label_gap_reason || first.structured_invalid_reason || 'No dosing sections could be retrieved from OpenFDA or DailyMed for this product.');

const lines = [
  '🚫 <b>No labeled source could support an answer</b>',
  '',
  'Drug: <b>' + String(rxNormData.target_generic_name || rxNormData.target.original_input || 'unresolved') + '</b> (RxCUI: <code>' + String(rxNormData.target_rxcui || 'unknown') + '</code>)',
  'Reason: ' + detail,
  '',
  'What I will NOT do:',
  '• I do not fill monographs from memory when official label sections are unavailable.',
  '• I do not store AI-supposed data.',
  '',
  'Next steps for the pharmacist:',
  '• Re-send with the exact product/formulation/route (e.g. \"ceftriaxone 1g vial IV\").',
  '• If you have a verified local reference (Lexicomp, Trissel\'s, hospital protocol), reply to any earlier bot message about this drug with that content — it will enter the pharmacist review flow.',
  '• Try again later; fda.gov / dailymed availability issues are usually temporary.',
];
lines.push('', '⚠️ ' + 'Estimates are not dose recommendations.');

return [{ json: { ...base, reply_html: lines.join('\n') } }];
