// Static operational notice. Clinical processing is disconnected pending Phase 1 integration.
const first = $input.first().json;
return [{ json: { ...first, reply_html: 'Clinova clinical processing is temporarily unavailable during safety work. Do not submit patient information. Consult a qualified pharmacist and applicable references.' } }];
