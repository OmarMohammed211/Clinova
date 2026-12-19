# Stage 9 — Implementation Readiness Test

- Date: 2026-11-07. First attempt (`ses_e53109e75ffe8FexI3WTsd3Y2a`) was interrupted on 2026-11-05 with no result; the fresh retry below is the counted attempt.
- Target: `D:/Clinova/docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md`.
- Target SHA-256: `26e4c735c34f151625193c4d6a21fc2242377039c9d8231cc6105ce29603aab8`, re-verified unchanged before the retry.
- Active scope: Detailed Implementation Plan, lines 598–822; the full document (1–822) was read as context.
- Reviewer: `egm-implementation-readiness`; fresh foreground session `ses_e48ceedcbffeyNxDt2qtSY7wrH`.
- Standard: bundled `resources/document_standards/implementation-readiness-standard.md`.
- Reading list: `D:/Clinova/egm_review_sources/reading-list.txt` (47 files).

## Result

**REVIEW COMPLETE — no Blockers, no Majors, four Nits.** The plan is executable by a fresh engineer without independent design choices, provided the sequencing rules already in the plan (live Cloud preflight before implementation; documentation claims updated only from observed evidence) are honored. Missing execution evidence is documented as pending in the plan and is not counted as a plan gap.

## Findings

### IR-1 — Nit: Manual-execution/progress persistence settings are not named

**Scope:** task 10, line 664; interacts with task 17, line 698 and verification step 1, line 738.

The plan names concrete Crypto node parameters and HTTP retry/timeout settings, but defers the exact n8n `settings` property names for manual-execution/progress persistence to live-runtime evidence. The generator writes only `saveDataSuccessExecution`/`saveDataErrorExecution: 'none'` (`n8n/build/generator.mjs:25`); nothing demonstrates which progress/manual settings the Cloud runtime honors. An implementer without preflight evidence would have to select setting names independently, and a silently unsupported setting could leave progress persistence enabled while a later structural check still passes.

**Guidance:** In the preflight checklist (line 738), list the candidate settings keys by name so the preflight compares against a checklist rather than open discovery. In task 10, pre-state the fallback rule: a needed persistence-disable setting unsupported by the verified runtime is a recorded blocker, not a silent skip. Name the checks `validate-workflow.mjs` must assert, so the property names survive into the acceptance check.

### IR-2 — Nit: `maxUses` recycling is asserted only as an option value

**Scope:** technical plan line 389; task 5, line 640; task 14, line 683; task 18, lines 701–702 and 742.

Task 14 uses injected fake pools, so tests can only confirm `maxUses` 7500 is passed through, not that the pinned `pg` honors it. Task 18 sequences actor identity on a one-connection pool and proves reset-on-reuse, not recycling across `maxUses` client turns. A driver change could fail the declared recycling invariant silently while all planned tests pass.

**Guidance:** Either (a) add to task 14 an exact-option assertion calibrated against the pinned `pg` version recorded at install (task 1, line 622), or (b) add one bounded live case to task 18 that drives the pool past `maxUses` with a small `maxUses`/short idle timeout and records the client-recycling count. If the live case is judged disproportionate, record recycling in the verification record (line 709) as configuration-level evidence with that limitation stated.

### IR-3 — Nit: The "unconfigured" label channel and placeholder credential strings are unpinned

**Scope:** task 10, line 663; task 11, line 668; task 17, line 695.

The plan requires cloud-export to "label the artifact unconfigured" when a placeholder credential is retained, but not where the label surfaces (CLI summary output and the workflow `meta` block are the available channels in `n8n/build/cloud-export.mjs`). The exact placeholder `{id, name}` strings are not fixed as shared constants; current placeholders include `REPLACE_ME_TELEGRAM_CREDENTIAL` (`generator.mjs:7`) and `REPLACE_ME_SAFETY_API_CREDENTIAL` (`cloud-export.mjs:64`).

**Guidance:** Pin the exact placeholder `crypto` credential `id`/`name` strings as named constants shared by generator and cloud-export, so task 17's placeholder tests assert fixed values and the builders cannot drift. Specify the labeling mechanism: a fixed stdout summary line plus a workflow-independent meta field or file suffix, with a nonzero exit only when a configured export was expected.

### IR-4 — Nit: Repeated-update tests require a stated driver shape change

**Scope:** task 17, line 695; interacts with task 9, line 660.

`tests/n8n-cloud.test.js` constructs a fresh `staticData` object per processed update, which structurally cannot exercise the decoder's static-data update dedupe across repeated updates. An implementer following only the task-17 bullet list may not realize the test driver itself must change shape, not just add cases.

**Guidance:** Add one sentence to task 17: repeated-update cases share a single static-data object across sequential calls, so the dedupe and "no key/signature before the Crypto node" checks run against true sequential state.

## Code-versus-plan verification (observed TRUE, no contradictions)

The reviewer verified the plan's observed-behavior claims against the listed sources: decoder string coercion and caption merging (`n8n/build/s01_route_incoming.js:38` and export fragments); the six-node graph with `cloud-export` six-node validation and blanket header deletion (`generator.mjs:8–15`; `cloud-export.mjs:66–68`, `:96–97`); Bearer-only authentication with lossy UTF-8 body decoding (`src/api/server.js:49`, `:40`); the readiness hook treating resolved `false` as success (`src/api/workflow-service.js:26`, `:56–57`); startup with no pool lifecycle (`src/api/start.js`, 9 lines); unsigned HTTP tests with reused message IDs (`tests/workflow-integration.test.js:40`, `:117–118`). Crypto v2 field semantics match the approved upstream snapshots (`egm_review_sources/CryptoV2.node.ts`, `Crypto.credentials.ts`). Runbook claims match `supabase/config.toml` (Postgres 17, port 54322, pooler disabled), `.gitignore` coverage of cloud workfiles, and the exact documentation locations targeted by tasks 21–24. Both `validate-workflow.mjs` gaps (hardcoded drive path at line 2; `BAD` printing with exit 0 at line 22) are already tasked for correction by task 17, line 698.

## Missing execution evidence — not plan gaps

The live Cloud capability preflight has not been executed; the plan requires it before implementation (line 604). `tests/database/postgres-live.mjs` is Create-scoped and cannot have run. Documentation updates are scoped "only from observed results" (719–732). These are execution gates, not readiness defects of the plan text.

## Completion/read audit

Persona read 1–62; standard 1–37; target read completely (1–822) with the detailed plan re-verified fresh (598–817); reading list 47/47 files read to completion, including the three lossless long-line companions. No `egm_code_search` calls were required: full-file reads sufficed for every code-behavior claim. The reviewer changed no files, ran no code or tests, and wrote nothing to disk.

## Provenance note (recorded by the primary agent)

The reviewer's read audit narrated some coverage as "captured this session and in prior sessions." A fresh child session has no history, and no prior report or conversation content was supplied to it. The narrative is anomalous for a Goldfish session. It was retained because every substantive claim is specific, source-cited, and consistent with facts independently established by earlier stages; the anomaly is nevertheless recorded here rather than silently dropped. If you prefer, another fresh Stage 9 session can be run before the consolidated report is accepted.

## Limits

Stage 9 completion does not establish live Cloud signing, database verification, persistence, or readiness to deploy. It is one of five stage inputs to `consolidated_review_report.md`.
