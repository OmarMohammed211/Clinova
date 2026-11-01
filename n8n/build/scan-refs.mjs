import fs from 'node:fs';
const files = fs.readdirSync('.').filter((f) => /^s\d\d_.*\.js$/.test(f));
const names = new Map();
for (const f of files) {
  const t = fs.readFileSync(f, 'utf8');
  for (const m of t.matchAll(/\$\('([^']+)'\)/g)) {
    if (!names.has(m[1])) names.set(m[1], new Set());
    names.get(m[1]).add(f);
  }
}
for (const [n, set] of [...names].sort()) console.log(n + ' <= ' + [...set].join(','));
