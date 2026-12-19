// Review-artifact helper only. Reads workflow JSON as text; never executes it.
// Does not modify a source file, workflow, configuration, or dependency.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..');
const sources = [
  'n8n/clinova-workflow.json',
  'n8n/cloud-ready-workflow.json',
  'n8n/cloud-current-workflow.json',
];

for (const relative of sources) {
  const source = path.join(root, relative);
  const bytes = fs.readFileSync(source);
  const lines = bytes.toString('utf8').split(/\r?\n/);
  const output = path.join(import.meta.dirname, `${path.basename(source)}.long-lines.txt`);
  if (fs.existsSync(output)) throw new Error('Refusing to replace a review view.');
  const out = [
    `Source: ${source.replaceAll('\\', '/')}`,
    `Source SHA-256: ${createHash('sha256').update(bytes).digest('hex')}`,
    'Lossless supplementary view of source lines longer than 1600 characters.',
    'Each quoted fragment is one JSON string. Concatenate its decoded value',
    'with the following fragments of the same source line, with no separator.',
    'All short source lines must still be read from the original file.',
    'No workflow code is executed; no original content is changed or omitted.',
    '',
  ];
  let count = 0;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (line.length <= 1600) continue;
    const fragments = [];
    for (let offset = 0; offset < line.length; offset += 200) {
      fragments.push(JSON.stringify(line.slice(offset, offset + 200)));
    }
    if (fragments.map(fragment => JSON.parse(fragment)).join('') !== line) {
      throw new Error('Fragment reconstruction failed.');
    }
    out.push(`SOURCE LINE ${index + 1}; ${line.length} UTF-16 code units; ${fragments.length} fragments`);
    out.push(...fragments, `END SOURCE LINE ${index + 1}`, '');
    count++;
  }
  if (out.some(line => line.length > 1600)) throw new Error('Review line remains too long.');
  fs.writeFileSync(output, out.join('\n') + '\n', { flag: 'wx' });
  if (!fs.readFileSync(source).equals(bytes)) throw new Error('Source changed during snapshot.');
  console.log(JSON.stringify({
    source: relative,
    view: output.replaceAll('\\', '/'),
    recoveredLines: count,
    sourceUnchanged: true,
    exactReconstruction: true,
    maxViewLineCharacters: Math.max(...out.map(line => line.length)),
  }));
}
