# Stage 5 — Initial Zoom Out

- Date: 2026-11-05.
- Target: `D:/Clinova/docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md`, lines 1–822.
- Target SHA-256: `26e4c735c34f151625193c4d6a21fc2242377039c9d8231cc6105ce29603aab8`.
- Reviewer: `egm-zoom-out`, fresh foreground session `ses_e538f4eefffeQcrCVyXYVKTro7`.
- Standard: bundled `resources/document_standards/zoom-out-standard.md`.
- Completion: **COMPLETE**. All required reads and actual code searches completed; required finding fields were returned.
- Result: **1 Major, 2 Nits. Changes requested before architectural acceptance.** This is not implementation or deployment approval.
- Report written by the primary agent from the completed independent reviewer result. Finding IDs are added for traceability.

## Findings

### ZO-01 — Major: Keep database readiness behind an operator-only boundary

**Affected scope:** 377, 459–466, 649, 655.

Unauthenticated `/ready` requests would acquire connections and perform the full role/privilege probe using the same pool required by signed case requests. The documented Cloud deployment exposes the safety listener through reachable HTTPS; the plan specifies no boundary keeping `/ready` private. Pool limits and deadlines do not bound incoming probe volume, so callers without either credential could compete with case traffic for database capacity.

**Simplicity rationale:** Keep public `/health` inexpensive and database-free. Make `/ready` internal-only, or reuse the existing Bearer check before database work. This avoids creating an expensive public endpoint that subsequently needs another protection mechanism. Verify that unauthorized public probes cause no database calls.

### ZO-02 — Nit: Simplify the runtime-role membership policy

**Affected scope:** 350–377; implementation 641, 683.

The documented runtime needs direct grants to one dedicated role, yet the policy accommodates other memberships while classifying their transitive privileges through flags and named deny lists. No legitimate ordinary membership is identified.

**Simplicity rationale:** Unless such membership is required, reject membership of the runtime in any other role. Retain attribute, ownership and effective `PUBLIC`-grant checks. This removes unnecessary policy exceptions and associated test branches without weakening isolation.

### ZO-03 — Nit: Give transaction mechanics one normative home below the semantic split

**Affected scope:** feature sections 383–437, 453; repeated in implementation 638–644, 682–684.

The architecture section includes literal pool-construction options, lifecycle pseudocode, flag bookkeeping and timer mechanics already covered by the detailed plan.

**Simplicity rationale:** Keep transaction ownership, bounded completion and uncertain-commit guarantees in the feature section; consolidate implementation mechanics below line 598. The exact signing bytes, wire headers and security constraints appropriately remain architectural contracts.

## Architectural assessment

Context is sufficient. The separate Postgres path is justified by the existing adapter's JWT/PostgREST boundary. Temporary memory storage and process-local replay are explicit Stage 1 limitations, not concealed persistence claims. Existing renderer, service and workflow-builder boundaries are retained.

## Completion and read audit

- Target fully covered: 1–300, 301–597, 598–817, 818–822. Feature scope: 1–597; detailed scope, reconciliation and handoff: 598–822.
- Bundled persona: `agents/zoom_out.md` 1–74.
- Applied standard: `resources/document_standards/zoom-out-standard.md` 1–60.
- Canonical review instructions: `skills/egm-review/SKILL.md` 1–424.
- Reading-list inventory: `egm_review_sources/reading-list.txt` 1–47.
- All 47 listed files read completely. Inclusive coverage follows; paths are relative to `D:/Clinova`.

| Group | Complete file coverage |
|---|---|
| Root | `package.json` 1–18; `package-lock.json` 1–36; `.env.example` 1–23; `.gitignore` 1–20; `README.md` 1–34; `concepts_brief.md` 1–239 |
| Backend | `src/api/server.js` 1–63; `src/api/workflow-service.js` 1–149; `src/api/start.js` 1–9; `src/server.js` 1–7; `src/db/supabase.js` 1–91; `src/patient/case-session.js` 1–96 |
| `n8n/build/` | `s01_route_incoming.js` 1–111; `generator.mjs` 1–27; `cloud-export.mjs` 1–136; `harness.mjs` 1–851; `validate-workflow.mjs` 1–26; `s43_restricted_status.js` 1–35 |
| Workflow exports | `n8n/clinova-workflow.json` 1–234; `n8n/cloud-ready-workflow.json` 1–235; `n8n/cloud-current-workflow.json` 1–5153 |
| Required tests | `tests/workflow-integration.test.js` 1–273; `tests/n8n-cloud.test.js` 1–119; `tests/phase1-safety.test.js` 1–225 |
| `docs/` | `architecture.md` 1–33; `database.md` 1–54; `supabase-setup.md` 1–32; `phase1-integration.md` 1–131; `build-status.md` 1–32; `designs/phase-1.5-persistent-case-storage.md` 1–244 |
| n8n documentation | `n8n/README.md` 1–9; under `n8n/docs/`: `CLOUD_SETUP.md` 1–70; `CREDENTIALS_SETUP.md` 1–49; `ENVIRONMENT_VARIABLES.md` 1–63; `NODE_CONFIGURATION.md` 1–130; `DATABASE_CONNECTION.md` 1–88; `TESTING.md` 1–90; supplied `PHASE1_RUNTIME_TEST_REPORT.md` 1–253 |
| Supabase | `supabase/seed.sql` 1–15; `supabase/config.toml` 1–416 |
| Approved snapshots | Under `egm_review_sources/`: `n8n-code-node.md` 1–150; `CryptoV2.node.ts` 1–888; `Crypto.credentials.ts` 1–71; `node-postgres-ssl.md` 1–162 |
| Lossless companions | Under `egm_review_sources/`: `clinova-workflow.json.long-lines.txt` 1–60; `cloud-ready-workflow.json.long-lines.txt` 1–59; `cloud-current-workflow.json.long-lines.txt` 1–994 |

Clipped workflow lines were recovered through those companions; truncated read output was recovered through follow-up reads.

Additional relevant search matches read completely:

- `src/health.js` 1–14.
- `src/integrations/labels/http.js` 1–85; `labels/service.js` 1–56.
- `src/integrations/openai-patient-extractor.js` 1–31; `rxnorm-service.js` 1–288.
- `src/interactions/engine.js` 1–92.
- `tests/database/migrations.test.js` 1–142; `supabase.test.js` 1–56.
- `tests/interaction-engine.test.js` 1–71; `label-retrieval.test.js` 1–136; `rxnorm-service.test.js` 1–242.
- `supabase/migrations/20261031000100_foundation.sql` 1–65.
- `supabase/migrations/20261031000200_clinical_database.sql` 1–328.

## Actual reuse-search audit

The reviewer made 11 `egm_code_search` calls covering six distinct query sets; sets 1–5 were repeated during reconciliation. Every result returned `truncated: false` and `excludedEntries: 0`. All relevant matching files were read. “All four roots” means `src`, `tests`, `n8n/build`, and `supabase/migrations`, not the entire repository.

1. **New foundation APIs — all four roots, 91 files, case-sensitive.** Terms: `createActorAssertionVerifier`, `canonicalActorPayload`, `createMemoryReplayStore`, `readActorAssertionConfig`, `createHmac`, `timingSafeEqual`, `withActor`, `createPostgresDatabase`, `readDatabaseConfig`, `assertRuntimeRole`, `checkReadiness`, `createSafetyRuntime`, `postgres`, `PGHOST`, `checkServerIdentity`. Outcome: only existing `timingSafeEqual` usage in `src/api/server.js`; no equivalent assertion or direct-Postgres foundation found.
2. **Related runtime facilities — `src`, 25 files, case-insensitive.** Terms: `replay`, `cache`, `set_config`, `BEGIN`, `ROLLBACK`, `Pool`, `readinessCheck`, `AbortController`, `SIGTERM`, `createHealthServer`, `jwt`, `JWT`. Outcome: existing readiness hook, health server, PostgREST/JWT adapter and research HTTP/cache facilities. Those caches and timeout wrappers do not supply the required non-evicting replay or transaction-cancellation semantics.
3. **Configuration, normalization and lifecycle — all four roots, 91 files, case-insensitive.** Terms: `readConfig`, `ConfigError`, `createSecureContext`, `checkServerIdentity`, `isIP(`, `PGOPTIONS`, `DATABASE_URL`, `SSL_MODE`, `jwtPayload`, `TextDecoder`, `isWellFormed`, `rawHeaders`, `getCredentials`, `canonical`, `timingSafeEqual`, `createHmac`, `performance.now`, `hrtime`, `process.on`. Outcome: existing token/JWT handling, nonfatal HTTP text decoding and canonical-export tooling; no equivalent secure database configuration or lifecycle facility.
4. **Test infrastructure — `tests`, 15 files, case-insensitive.** Terms: `createServer`, `serverFor`, `client(`, `mkdtemp`, `PGlite`, `new Pool`, `BEGIN`, `ROLLBACK`, `createHmac`, `certificate`, `tls`, `spawn`, `mock.timers`, `now:`, `credential`. Outcome: reusable HTTP-test clients, temporary-directory/child-process patterns, injected clocks and credential-export tests. PGlite fixtures cannot replace the proposed real-role/pool/TLS checks; no existing signing or TLS fixture suite found.
5. **Database policy patterns — `supabase/migrations`, 2 files, case-insensitive.** Terms: `create role`, `role`, `current_setting`, `set_config`, `transaction`, `begin`, `rollback`, `has_schema_privilege`, `pg_catalog`, `append_only`. Outcome: clinical authorization and append-only patterns exist, but not the proposed Telegram actor transaction or runtime-role foundation. Reusing the clinical identity model would cross the intended boundary.
6. **Probe authorization/admission — `src`, 25 files, case-insensitive.** Terms: `validToken`, `readinessCheck`, `maxConnections`, `maxPending`, `rateLimit`, `rate_limit`, `/health`, `/ready`. Outcome: existing Bearer verification and database-free health routes are available for reuse; no existing readiness route or matching admission-control facility found. This supports ZO-01.

## Limits

The reviewer reported no edits, report writes, delegation, project execution or tests. Only approved external snapshots were used. No other reviewer reports or unsolicited history were accessed.

Live Cloud signing remains unverified; linked-cloud Supabase verification remains blocked. The supplied historical unsigned runtime results are not evidence that this foundation has passed. The consolidated preset continues through later stages without accepting or applying these findings automatically.
