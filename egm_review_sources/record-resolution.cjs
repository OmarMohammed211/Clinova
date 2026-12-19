'use strict';
// Mark goldfish_review_report.md resolved; append the resolution record to
// consolidated_review_report.md and the ledger row to review_intake.md.
const fs = require('node:fs');
const assert = require('node:assert/strict');

const read = f => fs.readFileSync(f, 'utf8');
const writeTxt = (f, t) => fs.writeFileSync(f, t, 'utf8');
const once = (t, s) => assert.equal(t.split(s).length - 1, 1, 'unique marker: ' + s.slice(0, 60));

// A. goldfish_review_report.md — Status block right after the H1.
const gold = 'D:/Clinova/goldfish_review_report.md';
let g = read(gold);
const STATUS = [
  '',
  '**Status: RESOLVED — 2026-11-08.** Dispositions: accepted 22 · contested 0 · escalated 0 · declined 0 · remaining unaddressed 0 (all 22 items were PROPOSE FIX; none contested or declined). The user supplied the resolved document out-of-band; the primary agent diffed baseline to resolved (`egm_review_sources/resolution-diff-git.txt`: 34 hunks, +41/−64, every hunk mapped to a consolidated finding), ran the disposition marker matrix (`egm_review_sources/verify-resolution.cjs`), and placed the resolved draft as the project target `docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md`, SHA-256 `b210a04805458f5cd261a2b1d4e9e6d12a5c734b635bfd83624ae62799ddbbd2`. The reviewed baseline is preserved byte-exact at `egm_review_sources/target-review-baseline-26e4c735.md` (SHA-256 `26e4c735c34f151625193c4d6a21fc2242377039c9d8231cc6105ce29603aab8`). Residual wording notes are in `consolidated_review_report.md`, section "Resolution record (2026-11-08)".',
  ''
].join('\n');
once(g, '# Goldfish Annotated Review Report\n');
g = g.replace('# Goldfish Annotated Review Report\n', '# Goldfish Annotated Review Report\n' + STATUS);
once(g, '**Status: RESOLVED — 2026-11-08.**');
writeTxt(gold, g);

// B. consolidated_review_report.md — Resolution record section.
const cons = 'D:/Clinova/consolidated_review_report.md';
let c = read(cons);
const ANCHOR = 'finding C-01 requires a policy choice (internal-only vs. Bearer-gated vs. bounded admission) that cannot be auto-resolved.';
once(c, ANCHOR);
const RESOLUTION = [ANCHOR, '', '## Resolution record (2026-11-08)', '', 'At the Stage 9 terminal gate the user selected "Resolve findings with agent". On 2026-11-07 the user supplied an out-of-band resolved document and resolution log (preserved at `egm_review_sources/stage1-review-resolution-log.md`; log records author authorization from the gate replay of Option 1). On 2026-11-08 the primary agent verified the resolved draft and placed it as the project target. The review content above is the immutable **review baseline** (SHA-256 `26e4c735c34f151625193c4d6a21fc2242377039c9d8231cc6105ce29603aab8`, snapshot preserved byte-exact at `egm_review_sources/target-review-baseline-26e4c735.md`); the resolved draft supersedes the "no finding applied" statement above, which remains true of the reviewed snapshot. The finding IDs below refer to that baseline. The resolved draft is SHA-256 `b210a04805458f5cd261a2b1d4e9e6d12a5c734b635bfd83624ae62799ddbbd2` (822 → 799 content lines, net −22).', '', '**Result:** accepted 22 · contested 0 · escalated 0 · declined 0 · remaining 0. Dispositions per finding are in the resolution log.', '', '### Verification performed by the primary agent', '', '- **Diff:** `egm_review_sources/resolution-diff-git.txt` (git engine): 34 hunks, +41/−64 lines. Every hunk maps to a consolidated disposition; no other edits in the body or the approval record.', '- **Marker matrix:** `egm_review_sources/verify-resolution.cjs` — literal string checks per disposition, all present. Verified anchors (resolved-draft line numbers): C-01 → 441, 450, 625; C-02 → 376, 617, 659, 718; C-03 → 193, 651; C-04 → 33, 314; C-05 → 294, 311 (error table), 650; C-06 → 329, 372, 617; C-07 → 478, 487, 519, 545, 551, 567, 792–793 (with C-16 → 525 and C-17 → 510 in shared lines); C-08 → 28, 499; C-09 → 570; C-10 → 360, 372, 617; C-11 → 385, 389, 616, 619; C-12 → 389; C-13 → 551; C-14 → 720; C-15 → 24; C-18 → removed at old line 561 (now 537), folded into 441; C-19 → 245, 640, 674; C-20 → 718; C-21 → 639, 644, 671; C-22 → 671.', '- **Removals proven:** baseline held `Rejected by author` ×7 and `Rejected for Stage 1 by author` ×1 (8 attributions); resolved file holds none. `proves who sent the update`, `third writable copy`, `not an HTTP rate limiter`, `already stores patient payloads`, `most likely to leak`, `Add unauthenticated GET /ready` — all absent in the resolved draft.', '- **Boundaries verified intact:** in-memory case store with exact-`true` readiness; bounded 10,000-entry non-evicting replay guard; no unsigned fallback; no automatic retries; `verify-full` TLS policy; `pg` as the only new runtime dependency; separate migration/runtime roles; transaction-local actor; fail-closed startup; the preflight still admitted as not yet executed ("has not executed that preflight", line 580); publication as a later separate human gate (646, 701); clinical hold and synthetic-only data preserved.', '', '### Verification notes — residual wording gaps (recorded, not new findings)', '', '1. The log\'s C-01 row says "Added failure and burst/slow-DB test requirements"; the applied text specifies readiness degradation, stop-state and bearer-order tests (tasks 15–16, failure table) and the full admission policy (441/450/625), but the literal words "burst"/"slow-database" appear nowhere in the test tasks. Whether to add one sentence of probe-burst coverage to task 15 is the user\'s call.', '2. Task 16 does not repeat the `assertion_body_invalid` label; the mapping is normative at 294/311 and covered by task-12 body-invalid tests (650).', '3. Task 5 says "validate before acquisition" without restating the actor grammar; the normative grammar statement lives at 389.', '', '### State after resolution', '', 'The resolved design carries the review\'s decisions and remains a design draft: approval of a section is not implementation evidence. Standing gates are unchanged — the live n8n Cloud Crypto v2/credential preflight is mandatory before Stage 1 implementation; local Supabase provisioning (`clinova_runtime`, out-of-band role creation) remains the database gate; publication remains a separate later human approval. No application code, tests, migrations or live-verification results exist yet.'].join('\n');
c = c.replace(ANCHOR, RESOLUTION);
once(c, '## Resolution record (2026-11-08)');
writeTxt(cons, c);

// C. review_intake.md — completed-stage ledger row.
const intake = 'D:/Clinova/review_intake.md';
let t = read(intake);
const ROW = '| Consolidation | primary agent | `consolidated_review_report.md` | Written 2026-11-07; 0 Blockers, 9 Majors, 13 Nits consolidated from 28 raw findings. No finding applied to the target. |';
once(t, ROW);
t = t.replace(ROW, ROW + '\n| Resolution | user out-of-band document; verified by primary agent | `consolidated_review_report.md` (Resolution record), `goldfish_review_report.md` | Complete 2026-11-08; 22/22 dispositions verified in the resolved target, SHA-256 `b210a048…`; 0 contested, 0 declined; review baseline preserved (`egm_review_sources/target-review-baseline-26e4c735.md`). |');
once(t, '| Resolution | user out-of-band document; verified by primary agent |');
writeTxt(intake, t);

console.log(JSON.stringify({ goldfishStatus: true, consolidatedResolutionSection: true, intakeResolutionRow: true }));
