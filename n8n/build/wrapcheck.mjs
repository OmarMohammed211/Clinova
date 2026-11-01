import fs from 'node:fs';
const files = fs.readdirSync('.').filter((f) => /^s\d\d_.*\.js$/.test(f));
let bad = 0;
for (const f of files) {
  const body = fs.readFileSync(f, 'utf8');
  const wrapped = `return async function* nodeWrapped(){\n${body}\n}`;
  try { new Function('module', 'exports', 'require', 'globalThis2', wrapped)(); }
  catch (err) { bad++; console.log(f + ' -> ' + err.message); }
}
console.log(bad === 0 ? 'ALL ' + files.length + ' SNIPPETS COMPILE when wrapped in async function' : bad + ' failing');
