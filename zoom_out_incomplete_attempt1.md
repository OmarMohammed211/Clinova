# INCOMPLETE — Stage 5 Initial Zoom Out

Execution record: fresh foreground `egm-zoom-out`, session `ses_e53e0cd25ffeSr1J94Tc95vWPb`. The reviewer returned, but required reads were incomplete. The following is its complete result. These provisional findings are not a completed stage report or approval.

Reviewed the target’s feature scope **1–597** and detailed implementation scope **598–822**. Context is sufficient, but three required workflow exports contain clipped code lines, preventing a complete review.

## Provisional findings

### 1. [Nit] Mandatory preflight includes an unused signing path
- **Affected scope:** Lines **243–248, 706, 738**.
- **Simplicity rationale:** Code-node `crypto` availability cannot validate the selected credential-backed Crypto node, and its absence explicitly does not block that mechanism. Making this additional probe mandatory adds operator work without affecting the decision.
- **Evidence:** The captured `CryptoV2.node.ts`, lines **599–615, 691–710**, obtains the credential and performs HMAC internally. The proposed decoder deliberately performs no signing.
- **Alternative:** Make the Code-node probe optional diagnostics. Retain the mandatory live Crypto-v2 credential, known-result, and credential-reference-only export checks.

### 2. [Nit] Internal implementation mechanics spill into feature scope
- **Affected scope:** “Bounded pool” and “Transaction helper,” particularly lines **383–416**, duplicated in **638–644**.
- **Simplicity rationale:** Exact driver-object options and prescriptions for internal lifecycle bookkeeping dilute the architectural boundary and create duplicate maintenance points.
- **Evidence:** The feature section specifies pool properties and separately tracked implementation state; implementation task 5 repeats those mechanics. The supplied standard’s lines **43–49** distinguish architectural contracts from implementation details.
- **Alternative:** Keep connection bounds, transaction-local identity, cleanup guarantees, deadlines, and ambiguous-commit behavior in the feature section. Place driver-option details and internal bookkeeping prescriptions solely in the Detailed Implementation Plan. The canonical wire contract should remain explicit.

No Blocker or Major is established by the inspected content; this is **not a complete approval**.

## Reuse/search findings

Searches used filename inventories followed by candidate-file content inspection—not merely filename matching.

| Proposed responsibility | Existing evidence and conclusion |
|---|---|
| Assertion verification | `src/api/server.js:6–10,34–59` already provides constant-time Bearer checking, bounded parsing, and response filtering. Preserve these as planned. No equivalent HMAC assertion verifier was found in inspected candidates. |
| Replay admission | Decoder `markSeen` and `case-session.js:8–39` provide different deduplication scopes. RxNorm and label caches evict entries and are unsuitable security replay stores. A separate bounded guard is justified. |
| Configuration/direct Postgres | `src/db/supabase.js:21–57` requires end-user JWT/PostgREST authentication and offers no direct transaction interface. Package manifests declare no `pg` dependency. Keeping this adapter separate is appropriate. |
| Timeouts/lifecycle/readiness | `workflow-service.js:13–16,26–57` supplies the existing readiness seam and bounded waiting. Fetch adapters supply abort patterns, not SQL cleanup. Extend the readiness hook; do not reuse a bare promise race as transaction cancellation. |
| Workflow generation/credentials | Extend existing `generator.mjs`, `createCloudWorkflow`, `sourceCredentials`, and `credentialReference`; no replacement workflow framework is needed. The plan correctly accounts for blanket header deletion in `cloud-export.mjs:92–98`. |
| Tests/rendering | Reuse `serverFor`/`client` scaffolding, temporary-directory generator parity tests, and the existing restricted renderer. No direct-Postgres or HMAC fixture equivalent was found in inspected candidates. |
| Legacy authentication | `s08_auth_session.js` manages pharmacist JWT sessions, not actor assertions or SQL connections. It should remain disconnected. |

The documented temporary memory storage, process-local replay, disabled retries, deferred repository/RLS, and outstanding live capability checks were **not treated as undocumented omissions**.

## Read audit

All project-relative paths below resolve against **`D:/Clinova`**.

### Review controls — complete
- Bundled persona: `C:/Users/Administrator/.config/opencode/egm-v2/clinova-a912b4f/bundle/agents/zoom_out.md`, **1–74**, read first.
- Bundled standard: `C:/Users/Administrator/.config/opencode/egm-v2/clinova-a912b4f/bundle/resources/document_standards/zoom-out-standard.md`, **1–60**.
- `egm_review_sources/reading-list.txt`, **1–44**.
- `docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md`, **1–822**, complete.

### Selected sources — 41 complete, 3 partial

“Full” means complete content was read.

| # | File | Coverage |
|---:|---|---|
| 1 | `package.json` | Full |
| 2 | `package-lock.json` | Full |
| 3 | `.env.example` | Full |
| 4 | `src/api/server.js` | Full |
| 5 | `src/api/workflow-service.js` | Full |
| 6 | `src/api/start.js` | Full |
| 7 | `src/server.js` | Full |
| 8 | `n8n/build/s01_route_incoming.js` | Full |
| 9 | `n8n/build/generator.mjs` | Full |
| 10 | `n8n/clinova-workflow.json` | Partial A |
| 11 | `n8n/build/cloud-export.mjs` | Full |
| 12 | `n8n/cloud-ready-workflow.json` | Partial B |
| 13 | `n8n/cloud-current-workflow.json` | Partial C |
| 14 | `tests/workflow-integration.test.js` | Full |
| 15 | `tests/n8n-cloud.test.js` | Full |
| 16 | `tests/phase1-safety.test.js` | Full |
| 17 | `n8n/build/harness.mjs` | Full through 851; clipped tail recovered |
| 18 | `n8n/build/validate-workflow.mjs` | Full |
| 19 | `README.md` | Full |
| 20 | `docs/architecture.md` | Full |
| 21 | `docs/database.md` | Full |
| 22 | `docs/supabase-setup.md` | Full |
| 23 | `docs/phase1-integration.md` | Full |
| 24 | `docs/build-status.md` | Full |
| 25 | `n8n/README.md` | Full |
| 26 | `n8n/docs/CLOUD_SETUP.md` | Full |
| 27 | `n8n/docs/CREDENTIALS_SETUP.md` | Full |
| 28 | `n8n/docs/ENVIRONMENT_VARIABLES.md` | Full |
| 29 | `n8n/docs/NODE_CONFIGURATION.md` | Full |
| 30 | `n8n/docs/DATABASE_CONNECTION.md` | Full |
| 31 | `n8n/docs/TESTING.md` | Full |
| 32 | `src/db/supabase.js` | Full |
| 33 | `src/patient/case-session.js` | Full |
| 34 | `n8n/build/s43_restricted_status.js` | Full |
| 35 | `supabase/seed.sql` | Full |
| 36 | `supabase/config.toml` | Full |
| 37 | `.gitignore` | Full |
| 38 | `concepts_brief.md` | Full |
| 39 | `docs/designs/phase-1.5-persistent-case-storage.md` | Full |
| 40 | `n8n/docs/PHASE1_RUNTIME_TEST_REPORT.md` | Full |
| 41 | `egm_review_sources/n8n-code-node.md` | Full |
| 42 | `egm_review_sources/CryptoV2.node.ts` | Full |
| 43 | `egm_review_sources/Crypto.credentials.ts` | Full |
| 44 | `egm_review_sources/node-postgres-ssl.md` | Full |

### Unresolved truncation
The reader clips individual long lines at 2,000 characters and provides no character-offset pagination.

- **A:** Lines **1–234** visited; embedded-code lines **38, 123** remain clipped.
- **B:** Lines **1–235** visited; embedded-code lines **38, 124** remain clipped.
- **C:** Lines **1–5153** visited; clipped lines: **31, 278, 474, 519, 532, 605, 645, 659, 736, 913, 964, 1200, 1244, 1460, 1474, 1518, 1558, 1571, 1773, 1810, 1847, 1984, 2028, 2066, 2196, 2407, 2678, 2946, 3130, 3191, 3227, 3310, 3371, 3458**.

No required file returned a missing-file or permission error. Separately read snippets do **not** establish the complete contents of these exports.

### Additional content reads — complete
- `src/health.js` — 1–14
- `src/api/structured-intake.js` — 1–51
- `src/integrations/rxnorm-service.js` — 1–288
- `src/integrations/labels/http.js` — 1–85
- `src/integrations/labels/service.js` — 1–56
- `src/integrations/openai-patient-extractor.js` — 1–31
- `n8n/build/s08_auth_session.js` — 1–90
- `n8n/build/wrapcheck.mjs` — 1–10
- `n8n/build/scan-refs.mjs` — 1–11
- `tests/database/supabase.test.js` — 1–56
- `tests/database/migrations.test.js` — 1–142
- `tests/health.test.js` — 1–17

### Search inventory audit
- `glob("**/*", limit=500)` in `src/`: **25 files**.
- Same in `tests/`: **15 files**.
- Same in `n8n/build/`: **49 files**.
- `glob("migrations/*", limit=100)` in `supabase/`: **2 SQL files**, inventoried only.
- No inventory limit was reached. Absence conclusions are limited to the inspected candidates, not an exhaustive repository-wide textual search.

No files changed, reports written, code/tests executed, services provisioned, additional external links followed, or unsolicited prior reports retrieved. Completion requires an untruncated read-only view of the listed export lines.
