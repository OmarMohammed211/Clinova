// n8n Code node: "Build Curator Refusal" (Run Once for All Items)
// Non-pharmacist attempted a knowledge update: refuse without details.
const first = $input.first().json;
return [{ json: { ...$('Decode Incoming Update').first().json, reply_html: '✏️ Updates to drug knowledge are restricted to pharmacist accounts. Your correction was not processed.' } }];
