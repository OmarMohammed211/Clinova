// n8n Code node: "Assemble Final Response" (Run Once for All Items)
// Parses the decision agent output and upholds the self-check. If the agent or
// its safety flags fail, the snippet substitutes a deterministic fail-closed
// fallback built only from stored data (no AI prose). Context that HTTP nodes
// dropped along the way is pulled back from exclusive node references.
const first = $input.first().json;
const ctx = $('Prepare Clinical Context').first().json.clinical_context;
const interactionsData = (() => {
  try { return $('Map Interaction Results').first().json.interactions_result; } catch (err) { return null; }
})();

function fallbackReply(reason) {
  const record = ctx.drug_record || {};
  const lines = [];
  lines.push(ctx.verification_badge);
  lines.push('');
  lines.push('💊 <b>Drug:</b> ' + String(record.generic_name || 'unknown identity') + ' (RxCUI: <code>' + String(record.rxcui || 'unknown') + '</code>)');
  if (record.routes && record.routes.length) lines.push('🛤️ <b>Routes:</b> ' + record.routes.join(', '));
  const renal = ctx.renal_assessment;
  lines.push('');
  lines.push('🧪 <b>Renal estimates (reference only, if computed):</b>');
  if (renal && renal.cockcroft_gault_crcl_ml_min !== null) lines.push('• Cockcroft-Gault CrCl: ' + renal.cockcroft_gault_crcl_ml_min + ' mL/min');
  if (renal && renal.ckd_epi_2021_egfr_ml_min_1_73m2 !== null) lines.push('• CKD-EPI 2021 eGFR: ' + renal.ckd_epi_2021_egfr_ml_min_1_73m2 + ' mL/min/1.73 m²');
  if (!renal || (renal.cockcroft_gault_crcl_ml_min === null && renal.ckd_epi_2021_egfr_ml_min_1_73m2 === null)) {
    lines.push('• No renal estimates produced (' + (renal && renal.calculation_status ? renal.calculation_status : 'unknown') + ')');
    if (renal && Array.isArray(renal.missing_parameters) && renal.missing_parameters.length) lines.push('• Missing: ' + renal.missing_parameters.join('; '));
  }
  if (renal && Array.isArray(renal.limitations) && renal.limitations.length) lines.push('• Limits: ' + renal.limitations[0]);
  lines.push('');
  lines.push('🎯 <b>Reference ranges (label):</b> only standard labeling is shown; ' + ctx.dose_gate.reason);
  const cutoffs = record.renal_hepatic_adjustment && record.renal_hepatic_adjustment.renal_cutoffs;
  if (Array.isArray(cutoffs) && cutoffs.length) {
    for (const c of cutoffs.slice(0, 6)) {
      lines.push('• ' + String(c.renal_function_statements) + ' → ' + String(c.adjusted_dose));
    }
  }
  const inter = interactionsData && interactionsData.summary;
  lines.push('');
  lines.push('⚠️ <b>Drug–drug interaction (engine):</b> checked ' + (inter ? inter.pairs_checked : 0) + ' pairs; ' + (inter ? inter.pairs_found : 0) + ' stored records found. All entries unverified until pharmacist confirmation.');
  lines.push('');
  lines.push('⚠️ ' + ctx.dose_gate.advice);
  lines.push('🔒 <i>Automatic fallback used because the composed response failed internal safety self-checks (' + reason + ').</i>');
  return lines.join('\n');
}

let replyHtml = '';
let usedFallback = false;
let fallbackReason = '';
if (first && first.error !== undefined) {
  usedFallback = true;
  fallbackReason = 'decision agent call failed';
} else {
  const content = first.choices && first.choices[0] && first.choices[0].message && first.choices[0].message.content;
  if (content) {
    try {
      const parsed = JSON.parse(content);
      const self = parsed.self_check || {};
      const flagsOk = Object.values(self).every((v) => v === true) && Object.keys(self).length === 4;
      if (typeof parsed.telegram_html === 'string' && parsed.telegram_html.length > 0 && flagsOk) {
        replyHtml = parsed.telegram_html;
      } else {
        usedFallback = true;
        fallbackReason = 'self-check flags not all true';
      }
    } catch (err) {
      usedFallback = true;
      fallbackReason = 'decision agent output was not valid JSON';
    }
  } else {
    usedFallback = true;
    fallbackReason = 'decision agent call failed';
  }
}

return [{
  json: {
    ...first,
    reply_html: replyHtml || fallbackReply(fallbackReason),
    reply_used_fallback: usedFallback || replyHtml.length === 0,
    reply_fallback_reason: fallbackReason,
  },
}];
