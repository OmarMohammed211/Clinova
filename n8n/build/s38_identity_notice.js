// n8n Code node: "Build Identity Notice" (Run Once for All Items)
// The target drug identity is ambiguous/not found/api-error: show candidates,
// never auto-select, and stop the flow. No AI structuring occurs.
const first = $input.first().json;
const base = $('Decode Incoming Update').first().json;
const target = first.rxnorm.target || { original_input: '', candidates: [], status: 'not_found' };

const lines = ['🔍 <b>Drug identity needs confirmation</b>', '', 'Requested: <b>' + String(target.original_input || 'unspecified') + '</b> — status: ' + String(target.status)];
if (Array.isArray(target.candidates) && target.candidates.length) {
  lines.push('', '<b>Candidates (RxNorm):</b>');
  for (const c of target.candidates.slice(0, 8)) {
    lines.push('• <code>' + String(c.rxcui) + '</code> — ' + String(c.name || '(no name)') + (c.score ? ' (score ' + c.score + ')' : ''));
  }
  lines.push('');
  lines.push('Reply with the exact IN/ingredient or product plus the route/form you need, and I will continue.');
} else {
  lines.push('', 'No exact RxNorm match and no usable approximate entries. Reply with the ingredient name (generic) and formulation/route, e.g. \"ceftriaxone injection 1 g vial IV\".');
}
if (Array.isArray(first.rxnorm.unresolved_current_medications) && first.rxnorm.unresolved_current_medications.length) {
  lines.push('', '⚠️ Also unresolvable from your message: ' + first.rxnorm.unresolved_current_medications.map((u) => '"' + u.name + '"').join(', '));
}
lines.push('', '🔒 No database write and no monograph will be produced for an unconfirmed identity.');
lines.push('⚠️ Estimates are not dose recommendations.');

return [{ json: { ...base, reply_html: lines.join('\n') } }];
