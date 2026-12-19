'use strict';
// Place the user-resolved Stage 1 design draft into the project, preserving provenance.
const fs = require('node:fs');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const PROJ = 'D:/Clinova/docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md';
const DESK = 'C:/Users/Administrator/Desktop/phase-1.5-stage1-actor-assertion-postgres-foundation.md';
const LOGDESK = 'C:/Users/Administrator/Desktop/stage1-review-resolution-log.md';
const SRC = 'D:/Clinova/egm_review_sources';

// 1. Preserve the review baseline before anything overwrites it.
const baselineCopy = SRC + '/target-review-baseline-26e4c735.md';
fs.copyFileSync(PROJ, baselineCopy);
assert.equal(sha(baselineCopy), '26e4c735c34f151625193c4d6a21fc2242377039c9d8231cc6105ce29603aab8', 'baseline copy');

// 2. Take the user's resolution log into the project evidence directory.
const logCopy = SRC + '/stage1-review-resolution-log.md';
fs.copyFileSync(LOGDESK, logCopy);
assert.equal(sha(logCopy), sha(LOGDESK), 'log copy byte-exact');

// 3. Replace the project target with the verified resolved draft (byte copy).
fs.copyFileSync(DESK, PROJ);
assert.equal(sha(PROJ), 'b210a04805458f5cd261a2b1d4e9e6d12a5c734b635bfd83624ae62799ddbbd2', 'project target now resolved draft');

// 4. Remove intermediate diff-generation artifacts; keep the authoritative git diff + marker script.
for (const f of ['diff-tool.cjs', 'git-diff-tool.cjs', 'resolution-diff-26e4c735-to-b210a048.txt', 'resolution-hunk-map.txt', 'diff-check-result.json']) {
  fs.rmSync(SRC + '/' + f, { force: true });
}

// 5. Prove the desktop master and the project copy never diverge from here on this call.
assert.equal(sha(PROJ), sha(DESK), 'project == desktop master');
console.log(JSON.stringify({
  baselinePreserved: baselineCopy,
  baselineSha: sha(baselineCopy),
  logPreserved: logCopy,
  resolvedTargetSha: sha(PROJ),
  cleanup: ['diff-tool.cjs', 'git-diff-tool.cjs', 'resolution-diff-*.txt (LCS copy)', 'resolution-hunk-map.txt', 'diff-check-result.json']
}));
