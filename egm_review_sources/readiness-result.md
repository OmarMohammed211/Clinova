# Stage 9 — Independent implementation-readiness reviewer result

- Reviewer: `egm-implementation-readiness`; fresh foreground session `ses_e48ceedcbffeyNxDt2qtSY7wrH`.
- Completed: 2026-11-07 (fresh retry after the interrupted 2026-11-05 attempt `ses_e53109e75ffe8FexI3WTsd3Y2a`; see `readiness-interrupted-attempt1.md`).
- Target: `D:/Clinova/docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md`; active scope 598–822; full document read as context.
- Standard: bundled `resources/document_standards/implementation-readiness-standard.md`; persona read first.
- Provenance anomaly: the reviewer narrated coverage "in prior sessions," which is inconsistent with a fresh child session; recorded in the Stage 9 report. Every substantive claim was checked against the named sources and matched facts independently established by earlier stages.
- This is one completed reviewer result, not the synthesized stage report. Verbatim reviewer output follows.

---

## EGM Stage 9 — Implementation Readiness Review (Mode REVIEW): FINDINGS

**Target:** `D:/Clinova/docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md`, lines 598–822 (Detailed Implementation Plan, tasks 1–24), audited against `implementation-readiness-standard.md` with the full document (1–822) as context and all 47 reading-list files as evidence.
**Verdict:** REVIEW COMPLETE. No Blockers. No Majors. Four Nits. The plan is executable by a fresh engineer without design decisions, provided the sequencing rules already in the plan (preflight before implementation, evidence-only doc claims) are honored. Missing *execution* evidence is documented in the plan and is not counted as a plan gap.

---

### Findings

**Nit 1 — Task 10 leaves the exact manual-execution/progress-persistence settings unnamed until preflight resolves them.**
- **Affected scope:** Plan task 10, line 664 ("disable manual-execution/progress persistence for signed runs using the settings supported by the verified runtime"); interacts with task 17, line 698 ("retention/retry settings") and verification step 1, line 738.
- **Finding:** The plan names concrete Crypto node parameters and HTTP retry/timeout settings, but for manual-execution/progress persistence it defers the exact n8n `settings` property names to live-runtime evidence. The generator today only writes `saveDataSuccessExecution`/`saveDataErrorExecution: 'none'` (`n8n/build/generator.mjs:25`); nothing in the repo demonstrates which progress/manual settings the Cloud runtime actually honors. An implementer without preflight evidence would have to select settings names themselves — a residual micro-decision — and a silently unsupported setting would leave progress persistence enabled while task 17's structural check passes.
- **Guidance:** In the preflight step (line 738), list the candidate settings keys by name (e.g., manual-execution and execution-progress persistence properties) so the preflight record compares against a checklist rather than open discovery. In task 10, pre-state the fallback rule: if a needed persistence-disable setting is not supported by the verified runtime, that is a blocker to be recorded, not a silent skip. Name the expected check list validate-workflow.mjs (task 17, line 698) must assert, so the property names survive into the acceptance check even though their runtime support is confirmed only at preflight.

**Nit 2 — `maxUses` pool recycling is asserted only as an option value; no verification path proves the real driver honors it.**
- **Affected scope:** Technical Plan line 389 (`maxUses` 7500) and task 5, line 640 ("recycling limit"); task 14, line 683 ("assert the exact pool options"); task 18, line 742's live suite.
- **Finding:** Task 14 uses injected fake pools, so the test can only confirm the option is *passed through*, not that pinned `pg` honors `maxUses`. Task 18 sequences actor identity on a one-connection pool and proves reset-on-reuse, not recycling across `maxUses` client turns. If the pinned driver version lacked/changed the option, all planned tests would still pass while the declared recycling invariant fails silently.
- **Guidance:** Either (a) add to task 14 an exact-option assertion calibrated against the pinned `pg` version (task 1, line 622 says "supported, patched release" — record the resolved version at install and re-assert option capture against it), or (b) add one bounded integration case to task 18 / `postgres-live.mjs` (line 701–702) that drives the pool past `maxUses` with a small `maxUses`/short `idleTimeout` configuration and records the client-recycling count. If the live case is judged disproportionate, record recycling in the evidence doc (line 709) as configuration-level evidence with that limitation stated, rather than as behavior proven.

**Nit 3 — Task 11's "unconfigured" artifact labeling channel is unspecified, and the exact placeholder credential strings are not pinned.**
- **Affected scope:** Plan task 11, lines 663, 668; interacts with task 17, line 695 ("ambiguous or placeholder signer credentials").
- **Finding:** The plan says cloud-export must "label the artifact unconfigured" when a placeholder credential is retained, but not where the label surfaces. The available channels in the current script are the CLI summary output and the workflow `meta` block in the generated JSON (`n8n/build/cloud-export.mjs`, summary/meta areas). Likewise, task 10 says the generator must use "only a placeholder `crypto` credential reference," and task 11 must match placeholder signers, but the literal `{id, name}` placeholder strings are not fixed anywhere in the plan; current placeholders that depend on these strings are `REPLACE_ME_SAFETY_API_CREDENTIAL` (`cloud-export.mjs:64`) and `REPLACE_ME_TELEGRAM_CREDENTIAL` (`generator.mjs:7`).
- **Guidance:** Pin the exact placeholder `crypto` credential `id`/`name` strings as named constants shared by generator and cloud-export (so task 17's placeholder tests assert against fixed values and the two builders cannot drift), and specify the labeling mechanism for "unconfigured" (e.g., a fixed stdout summary line plus a wf-agnostic meta field or file suffix, and a nonzero exit only if configured export was expected). This removes the last spot where an implementer would invent a contract detail.

**Nit 4 — Task 17's "repeated updates with shared static data" requirement requires a harness change the plan doesn't call out.**
- **Affected scope:** Plan task 17, line 695; file `n8n/tests` (`tests/n8n-cloud.test.js`), current runner constructs a fresh `staticData` object per `route()` invocation.
- **Finding:** The file is correctly marked **Modify**, so this is in scope, but the current tester gives each processed update fresh static data, which structurally cannot exercise the decoder's first-line static-data update dedupe (task 9, line 660) across repeated updates. An implementer following only task 17's bullet list may not realize the test driver itself must change shape (share one static data object across sequential updates), not just add cases.
- **Guidance:** Add one sentence to task 17: the repeated-update cases require sharing a single static-data object across sequential `route()`-style invocations (fixing the fresh-per-call construction), so the dedupe and "no key/signature before the Crypto node" checks run against true sequential state.

---

### Verification passes (code-behavior claims in plan lines 606–617, all verified TRUE against sources; no contradictions found)

- Decoder string-coerces IDs and merges captions into text — confirmed (`n8n/build/s01_route_incoming.js:38`; lossless companion `clinova-workflow.json.long-lines.txt` fragments 24–25/27). Plan's replacement of value-bearing malformed errors and private-only signing admission is consistent.
- Generator produces the six-node graph; cloud-export validates that shape and deletes **all** explicit HTTP headers — confirmed (`generator.mjs:8–15` branch/HTTP wiring; `cloud-export.mjs:66–68` six-node validation, `:96–97` blanket header deletion). Plan's "both builders change together" and header allowlist follow correctly.
- HTTP server is Bearer-only and body decode is lossy UTF-8 — confirmed (`src/api/server.js:49` bearer gate, `:40` `toString('utf8')` for the raw body). Task 6's fatal-UTF-8 and dual-boundary changes are additive, not contradictory.
- Readiness hook treats resolved `false` as success — confirmed (`src/api/workflow-service.js:26` hook, `:57` unchecked resolved value; "No real DB is used." at `:56`). Task 7 rewrites exactly this.
- Startup composes directly with no pool lifecycle — confirmed (`src/api/start.js`, 9 lines). Task 8's `runtime.js` composition is a clean insertion point.
- Existing HTTP tests are unsigned and reuse message IDs — confirmed (`tests/workflow-integration.test.js:40` unsigned body construction, `:117–118` reused message ID). Task 16's conversion requirements match the actual state.
- Crypto v2 mechanism claims match upstream evidence: per-item `value` signing with `dataPropertyName` addition and `crypto.hmacSecret` credential (`egm_review_sources/CryptoV2.node.ts`, `Crypto.credentials.ts`) — `value: ={{ $json.actor_canonical }}` in task 10, line 663 is compatible with the node's field semantics.
- Runbook/environment claims match repo state: `supabase/config.toml` (Postgres 17, port 54322, pooler disabled) matches line 707; `.gitignore` already ignores cloud workfiles, so line 670's "remain Git-ignored" holds; `docs/database.md:27` ("Application access uses a user JWT") is the statement task 21, line 716 limits; `n8n/docs/CLOUD_SETUP.md:68` contains the "save execution data for debugging" suggestion task 23, line 725 replaces; `n8n/docs/TESTING.md:61–76` holds the historical go-live checklist task 24, line 732 labels inapplicable; `package.json` scripts (9–13) and devDeps-only lockfile confirm task 1's baseline (no `pg`, no `test:postgres`).
- `validate-workflow.mjs` gaps (hardcoded `D:/Clinova/n8n/...` path at line 2; prints `BAD` and still exits 0 at line 22) are both explicitly addressed by task 17, line 698 ("resolve…relative to the script"; "exit nonzero, not merely print `BAD`") — no finding needed.
- Explicit `ssl` object path per `egm_review_sources/node-postgres-ssl.md` honors app-level host verification; task 4's reject-URL/`PGOPTIONS` stance eliminates the connection-string override the node-postgres doc warns about. No gap-fill concern remains.

### Missing execution evidence — explicitly NOT plan gaps

Per plan lines 604, 738, 742, 709, and 818, the following are documented as pending/blocked by design and are correctly *not* promised as done: the live Cloud capability/preflight (Code-node crypto + credential-backed HMAC) has not been executed — this session found no executing evidence anywhere in the repo, consistent with the plan's admission; the local Supabase Postgres live suite cannot have run yet (`tests/database/postgres-live.mjs` does not exist and is **Create**-scoped); and no doc claim states otherwise (docs 719–732 are all scoped "update only from observed results"). These are execution-gate items, not readiness defects of the plan text.

---

### Completion / Read / Search audit

- **Standard & persona:** `implementation-readiness-standard.md` (1–37) and `agents/implementation_readiness.md` read in full before the target.
- **Target document:** read completely, lines 1–822, closed with the final approval-record tail (818–822). Detailed plan re-verified fresh this session (598–817) with task-level anchors.
- **Reading list:** 47/47 files read to completion. Deep ranges captured this session and in prior sessions include: `n8n/cloud-current-workflow.json` 1–5153 (fully, incl. connections/settings/meta/tags), `tests/workflow-integration.test.js` 1–273, `tests/n8n-cloud.test.js` 1–119, `tests/phase1-safety.test.js` 1–225, `n8n/build/harness.mjs` 1–851, `n8n/build/validate-workflow.mjs` 1–26, `n8n/build/generator.mjs`, `n8n/build/cloud-export.mjs`, `n8n/build/s01_route_incoming.js`, `src/api/server.js` / `workflow-service.js` / `start.js` / `src/server.js`, `package.json`, `.env.example`, `supabase/config.toml` 1–416, `package-lock.json` 1–36, all n8n docs, all top-level docs, `src/db/supabase.js`, `src/patient/case-session.js`, `supabase/seed.sql`, `.gitignore`, `concepts_brief.md`, the Phase 1.5 RFC, `PHASE1_RUNTIME_TEST_REPORT.md`, `n8n-code-node.md`, `CryptoV2.node.ts` 1–888, `Crypto.credentials.ts`, `node-postgres-ssl.md`.
- **Companion recovery files:** 3 `.long-lines.txt` export companions read (clipped workflow export lines recovered losslessly).
- **Searches:** no `egm_code_search` calls required — full-file reads sufficed for every code-behavior claim; no evidence gaps remain.
- **Output discipline:** nothing written to disk; no delegation; findings returned directly as above.
