# Stage 1 review intake

- Date: 2026-11-05.
- Target: `D:/Clinova/docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md`.
- Target SHA-256: `26e4c735c34f151625193c4d6a21fc2242377039c9d8231cc6105ce29603aab8`.
- Target length: 822 lines. Feature range: 1–597. Detailed range: 598–822.
- Selected mode: consolidated full review, five stages in order, without intermediate checkpoint pauses.
- Additional user context: none.
- Artifact directory: `D:/Clinova` (canonical working-directory default).
- Reading list: `D:/Clinova/egm_review_sources/reading-list.txt`.
- Local links: 40 existing files, resolved through real paths inside the project. Fourteen links point to planned files that do not yet exist and were skipped.
- External links: all four approved by the user. None excluded.
- Dispatch: fresh foreground registered reviewers. No synthesizer or worker is required; the primary agent writes the reports.
- No remediation, runtime changes, dependency installation, database provisioning, live workflow execution or publication is authorized by this review.

## External snapshots

The two Markdown files preserve the full page text returned by the web fetch tool, not a review summary. The raw HTTP bodies are retained alongside them. The two TypeScript files are the raw contents of the approved GitHub source views. These are moving-source snapshots, not evidence of the installed n8n Cloud version. Links inside these snapshots are not an additional approved reading list.

| Approved source | Reviewer copy | Raw HTTP copy / SHA-256 |
|---|---|---|
| `https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.code/` | `egm_review_sources/n8n-code-node.md` | `egm_review_sources/n8n-code-node.raw.html`; `30c68df5edbedff304f20dc95c85382e35b4bcf50a01ca956161fe5f10249100` |
| `https://github.com/n8n-io/n8n/blob/master/packages/nodes-base/nodes/Crypto/v2/CryptoV2.node.ts` | `egm_review_sources/CryptoV2.node.ts` | Same file, downloaded from the matching `raw.githubusercontent.com/n8n-io/n8n/master/` path; `abda03b7bed3b2670f108d4ee4012252bf116d2210b0868f590b71671f45a60c` |
| `https://github.com/n8n-io/n8n/blob/master/packages/nodes-base/credentials/Crypto.credentials.ts` | `egm_review_sources/Crypto.credentials.ts` | Same file, downloaded from the matching `raw.githubusercontent.com/n8n-io/n8n/master/` path; `462d9ef27dfa72409fc982dd9f6e6eb2ad7ea74279ebe6ba3ec276b277d16451` |
| `https://node-postgres.com/features/ssl` | `egm_review_sources/node-postgres-ssl.md` | `egm_review_sources/node-postgres-ssl.raw.html`; `6fe870b08cf540547f65808647a0e3b40e7759120ae27d117177bfab08d8a434` |

The n8n documentation HTTP request redirects only by removing the trailing slash. Raw bodies were downloaded as new evidence files; no existing project source was overwritten.

## Skipped links to planned files

All paths below are relative to `D:/Clinova`:

- `src/security/actor-assertion.js`
- `src/db/config.js`
- `src/db/postgres.js`
- `src/api/runtime.js`
- `tests/fixtures/actor-assertions.js`
- `tests/actor-assertion.test.js`
- `tests/database/config.test.js`
- `tests/fixtures/foundation-tls.js`
- `tests/database/postgres-tls.test.js`
- `tests/database/postgres.test.js`
- `tests/api-runtime.test.js`
- `tests/database/postgres-live.mjs`
- `docs/phase1.5-stage1-runbook.md`
- `docs/phase1.5-stage1-verification.md`

## Preservation baseline

- SHA-256 of `git diff --binary HEAD --`: `ff4e803aa57a5da26f1f0c307a91352b7de05f557ecacebc2ebfb7897c7a6242`.
- Broader RFC SHA-256: `c17a8766cdd91f4ab4fe40d8923a5d77a215f10419f52f1913d9a5f847b8abc6`.
- Concepts brief SHA-256: `d9771c599dada072b62240d68c5040118d27fdf62fd3cfc05b6b27738febe80f`.
- Existing ignored Cloud-ready export SHA-256: `3cd70b62f35fd6ad458adeea491ba00c54ef898320696da8e09bf05f7ed7c11e`.
- Existing ignored Cloud-current export SHA-256: `5f59d070679b906f7b699ba569224ec88592988d96449991b0dad422e26722b8`.

## Review completion rules

Each required reviewer must start, complete, read its persona, target scope, applicable standard and selected context, and return the required report structure. A missing read, completion or malformed report is incomplete, not a pass. Comprehension receives only the target and its persona. Intermediate Zoom Out requires the saved initial Zoom Out report. Each completed stage report must be written before the next stage begins.

Review completion does not establish live Cloud signing, database test success, readiness to deploy, persistent case storage or clinical readiness. Those remain separate evidence and approval gates.

## Readability recovery before Stage 5 retry

The first foreground reviewer returned `INCOMPLETE`: its reader clipped long single-line code strings in three workflow exports. Its full result is retained in `zoom_out_incomplete_attempt1.md`; it does not count as a completed stage and is not supplied to the fresh retry.

The reading list now contains the original 44 sources plus three lossless supplementary views. Each view contains every original line longer than 1,600 characters, split into short quoted fragments with original line numbers. Concatenating decoded fragments reconstructs each line exactly; the original files supply the remaining short lines. The artifact-only helper `egm_review_sources/create-read-views.mjs` generated these views without executing workflow code or changing source files. Reconstruction and unchanged-source checks passed for all three exports. The longest view line is 229 characters.

- `egm_review_sources/clinova-workflow.json.long-lines.txt`: 2 long source lines.
- `egm_review_sources/cloud-ready-workflow.json.long-lines.txt`: 2 long source lines.
- `egm_review_sources/cloud-current-workflow.json.long-lines.txt`: 42 long source lines.

These are reading aids, not new evidence, modified workflows, or implementation artifacts. They retain source references and must not be used as importable workflows. No target line or semantic range changed.

## Current execution status

| Attempt | Fresh session | Result |
|---|---|---|
| Initial Stage 5 | `ses_e53e0cd25ffeSr1J94Tc95vWPb` | Incomplete: clipped source lines. Full result in `zoom_out_incomplete_attempt1.md`. |
| Stage 5 retry | `ses_e53cf4183ffeNph8JItUJbWAE0` | Interrupted; no report or completion. Recorded in `zoom_out_interrupted_attempt2.md`. |
| Stage 5 after user requested continuation | `ses_e53c05eb0ffeJn5X7mdyK8WZMo` | All 47 selected files and governing material read, but required codebase content search unavailable. Full result in `zoom_out_incomplete_attempt3.md`. |
| Stage 5 after guarded-search repair | `ses_e538f4eefffeQcrCVyXYVKTro7` | Complete: all required reads, 11 actual guarded-search calls, 1 Major and 2 Nits. Saved as `zoom_out_report.md` before Stage 6. |
| Stage 7 style, first attempt | `ses_e53497b6effea76MC3J28o13XW` | Interrupted; no completed result/read audit. Recorded in `egm_review_sources/critic-style-interrupted-attempt1.md`. Fresh retry approved by the user. |
| Stage 9 readiness, first attempt | `ses_e53109e75ffe8FexI3WTsd3Y2a` | Interrupted 2026-11-05; no completed result/read audit. Recorded in `egm_review_sources/readiness-interrupted-attempt1.md`. Target re-verified unchanged on 2026-11-07; fresh retry dispatched with the user's approval. |

The first three actual-target attempts remain incomplete, not completed stages or approvals. The fourth completed Stage 5; its findings are not implementation approval. Later stages continue in the selected consolidated mode, with each report saved before the next stage starts.

A read-only inspection found explicit native `grep` denial for every reviewer. OpenCode's native grep permission applies to the query rather than every searched file, so granting it would not preserve secret-file protections. After the author's approval, the separately patched adapter gained an opt-in `egm_code_search` tool. It searches only the four permitted source roots, checks read permission per file, excludes protected/hidden/non-code/link paths, and returns locations rather than source text. Unrestricted grep, writes, shell and execution remain denied. The project configuration change was verified to contain only the opt-in and seven guarded-search allowances; global configuration and the bundled personas/standards were not changed.

Adapter typechecking and all 20 tests passed. After configuration reload, fresh foreground reviewer `ses_e53956c6bffe7ovgWmaay2BQRP` completed the synthetic search smoke test: an actual source search/read succeeded, protected and out-of-scope searches were rejected, and unsafe tools were unavailable. Evidence is saved in `egm_review_sources/reviewer-search-smoke-evidence.md`. This resolved the observed reviewer-tool blocker, not any design or live-environment gate. The actual Stage 5 review then restarted and completed in a new child session.

The target was rechecked before the latest dispatch: its SHA-256 and 1–597 / 598–822 split remain unchanged. Runtime code, dependencies, database state, live workflows, global configuration and the original EGM bundle remain untouched by this review.

## Completed-stage ledger

| Stage | Fresh reviewer session(s) | Saved report | Outcome |
|---|---|---|---|
| 5 — Initial Zoom Out | `ses_e538f4eefffeQcrCVyXYVKTro7` | `zoom_out_report.md` | Complete; 1 Major, 2 Nits. |
| 6 — Comprehension | `ses_e537a97d7ffe48UQQHA2obDAYG` | `comprehension_report.md` | Complete; full paraphrases retained; 4 Majors, 3 Nits. |
| 7 — Critic Review | Design `ses_e5368b6d0ffe5gdAFWUAM9SdGI`; structural `ses_e5352f3c2ffeE6gdCQ5uKmXPHM`; style `ses_e5332c7eeffeTu6yCUcsrqbwaZ` | `critic_report.md` | All three complete; 10 raw findings consolidated to 5 Majors and 4 Nits. No remediation applied. |
| 8 — Intermediate Zoom Out | `ses_e5328222affef8rc7SldLqeu5J` | `intermediate_zoom_out_report.md` | Complete; required initial report verified before dispatch; all three prior stage reports and selected context read; 2 Majors, 2 Nits. Earlier findings remain unapplied. |
| 9 — Implementation Readiness | `ses_e48ceedcbffeyNxDt2qtSY7wrH` | `implementation_readiness_report.md` | Complete 2026-11-07 after an interrupted first attempt; 0 Blockers, 0 Majors, 4 Nits. Provenance anomaly recorded in the stage report. |
| Consolidation | primary agent | `consolidated_review_report.md` | Written 2026-11-07; 0 Blockers, 9 Majors, 13 Nits consolidated from 28 raw findings. No finding applied to the target. |
| Resolution | user out-of-band document; verified by primary agent | `consolidated_review_report.md` (Resolution record), `goldfish_review_report.md` | Complete 2026-11-08; 22/22 dispositions verified in the resolved target, SHA-256 `b210a048…`; 0 contested, 0 declined; review baseline preserved (`egm_review_sources/target-review-baseline-26e4c735.md`). |

## Stage 1 standing-gate records (2026-11-08)

### Gate 1 — live n8n Cloud signing preflight: PASSED

- Operator ran the design's isolated, unpublished probe (synthetic non-secret values; probe workflow, probe credential and execution data deleted afterward; no unsigned/fallback path used).
- Operator-reported results: `cloudVersion: 2.45.7`; `cryptoV2Available: true` (downloaded workflow JSON shows `n8n-nodes-base.crypto`, `typeVersion: 2`); `cryptoCredentialTypeAvailable: true` (Crypto credential with `Hmac Secret` password field); `codeCryptoAvailable: true` (informational only); `credentialBackedHmacVerified: true` (Crypto-node digest matched the independently computed synthetic HMAC).
- Persistence settings (feeds C-19): `saveManualExecutions` supported (Cloud default: save); `saveExecutionProgress` supported (Cloud default: do not save). Both candidate keys are honored by the verified runtime; the "unsupported needed key" blocker rule stands as a guard but is not triggered.
- Consequence: the mandatory pre-implementation signing gate is satisfied. The formal evidence document (`docs/phase1.5-stage1-verification.md`, plan task 19) will start from this record.

### Gate 2 — local Supabase and `clinova_runtime`: VERIFIED

- Operator actions: Supabase CLI v3.0.0 installed; local stack started and healthy (DB port 54322; Postgres 17 per `supabase/config.toml`); role created out-of-band with `LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`; `REVOKE TEMPORARY ON DATABASE postgres FROM PUBLIC` applied; interactive `\password` completed before verification (password never seen by the primary agent).
- Primary-agent independent read-only verification (`egm_review_sources/gate-local-db-verification.sql`, facts-only output): role attributes match the contract exactly; memberships 0; TEMPORARY on database false; CREATE on `public` schema false; USAGE on `public` true; CONNECT on database true; no schema owned by the role; password hash present.
- Both Stage 1 standing gates are satisfied as of 2026-11-08. Plan tasks 1–24 are unblocked; the explicitly invoked live suite additionally needs the runtime role password supplied through protected configuration at invocation time, which is a build-time/invocation concern, not a gate.
