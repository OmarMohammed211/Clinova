# Stage 8 — Intermediate Zoom Out

- Date: 2026-11-05.
- Target: `D:/Clinova/docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md`, lines 1–822.
- Target SHA-256: `26e4c735c34f151625193c4d6a21fc2242377039c9d8231cc6105ce29603aab8`.
- Reviewer: `egm-zoom-out`; fresh foreground session `ses_e5328222affef8rc7SldLqeu5J`.
- Standard: bundled `resources/document_standards/zoom-out-standard.md`.
- Prerequisite: the primary agent verified and read `D:/Clinova/zoom_out_report.md` before dispatch and supplied its absolute path, plus the comprehension and critic stage reports.
- Result: **COMPLETE — revisions requested.** Two Major and two Nit architectural findings. No earlier finding was resolved by an applied target change.

The supplied reports contain recommendations, not applied fixes. The current target still contains the issues below. This review does not grant architectural, implementation or deployment acceptance.

## Architectural findings

### IZO-01 — Major: Protect and bound readiness before pool acquisition

**Affected scope:** 377–395, 439–466, 649, 655.

The proposed unauthenticated `/ready` performs full role/catalog transactions through the pool needed by signed requests. Connection limits and operation deadlines do not bound incoming work or queued acquisitions.

**Simplicity rationale:** Keep public `/health` database-free. Make `/ready` internal-only or reuse the existing Bearer check, and reject excess readiness work before acquisition. Authentication alone does not solve capacity exhaustion, especially under the stated leaked-token threat. A small admission limit is preferable to another pool, a monitoring subsystem or cached successful readiness.

Verify that unauthorized/excess probes cause no database acquisition, and that slow-database bursts remain bounded and recover.

### IZO-02 — Major: Complete the minimum effective-privilege policy

**Affected scope:** 350–377, 641, 683.

The checklist covers attributes, memberships, ownership and DDL authority, but does not explicitly reject unwanted effective application-object privileges such as DML, `TRUNCATE` or privileged function execution. “Stage 1 grants no clinical-table access” does not establish that effective access is absent.

**Simplicity rationale:** Define one narrowly scoped Stage 1 permission policy and test it through the existing startup/readiness check. Keep application access denied; defer case grants until the repository stage. Check direct, `PUBLIC` and reachable authority without introducing a general permission-analysis framework or automatic grant/revoke machinery.

The clinical append-only triggers cover UPDATE/DELETE, not TRUNCATE. This is a missing design invariant—not a claim that an unwanted grant currently exists.

### IZO-03 — Nit: Remove unsupported membership flexibility

**Affected scope:** 350–377, 641, 683.

The runtime needs direct grants to one dedicated role, yet the policy accommodates unspecified ordinary memberships while maintaining transitive flag checks and named deny lists.

**Simplicity rationale:** Unless an actual membership requirement exists, reject every runtime-role membership. Retain attribute, ownership and effective-`PUBLIC` checks. This reduces policy exceptions and tests.

This simplification does not by itself resolve CO-04's undefined “pharmacist account” username category or IZO-02's direct-grant gap.

### IZO-04 — Nit: Give transaction mechanics one normative home

**Affected scope:** 383–437, 453; repeated at 638–644 and 682–684.

The feature section contains literal pool options, lifecycle pseudocode, flag bookkeeping and timer mechanics already covered by the detailed plan.

**Simplicity rationale:** Keep transaction ownership, bounded completion, actor isolation and uncertain-commit guarantees above the line-598 split. Consolidate implementation mechanics below it. Exact signing bytes, wire headers and security boundaries should remain architectural contracts.

## Prior-finding dispositions

All recommendations remain unapplied. Severities below retain their prior-report classifications.

| Prior finding | Affected target scope | Disposition and smallest suitable response |
|---|---|---|
| ZO-01 — Major | 377, 459–466, 649, 655 | Retain; consolidated into IZO-01. Authorization and admission must precede database work. |
| ZO-02 — Nit | 350–377, 641, 683 | Retain as IZO-03. Prefer an empty membership set over unsupported exceptions. |
| ZO-03 — Nit | 383–437, 453, 638–644, 682–684 | Retain as IZO-04. Relocate mechanics; do not remove security guarantees. |
| CO-01 — Major | 178–201, 658–660 | Retain. Choose the assertion timestamp source and whole-second conversion. A contract clarification and fixture suffice; no second clock mechanism is needed. |
| CO-02 — Major | 32–33, 299–313, 647–648 | Retain. Reconcile the privacy promise with permitted status/envelope distinctions. Avoid another error-handling subsystem. |
| CO-03 — Major | 199, 294–313, 647–648, 674 | Retain. Map non-string, overlong and malformed-Unicode text explicitly in the existing closed error table. |
| CO-04 — Major | 328–344, 635, 641, 678 | Retain. Define the permitted runtime identity or an actionable rejection criterion. Clinical “pharmacist” application roles do not define a PostgreSQL login-name category. Do not load pharmacist credentials merely to classify accounts. |
| CO-05 — Nit | 399–405, 643, 684 | Retain. Bind `withActor` explicitly to verified `user_id` and its existing canonical grammar; avoid a second normalization policy. |
| CO-06 — Nit | 574–575 | Retain as a self-containment clarification. The brief/source identify multiple memory representations. Name the intended counterparts or remove the ordinal; do not expand Stage 1 into a storage refactor. |
| CO-07 — Nit | 383–395, 744 | Retain. Wrong-password tests need fresh authentication or an explicitly startup-only scope. Do not reconnect on every readiness probe merely to satisfy the test. |
| CR-01 — Major | 350–377 | Retain; consolidated into IZO-02. Use a bounded application-privilege policy, not a generic authorization framework. |
| CR-02 — Major | 377–395, 439–466, 649 | Retain; consolidated into IZO-01. Bound work before acquisition; coalescing alone must not accumulate unlimited waiters. |
| CR-03 — Major | Attributed alternatives, 502–591 | Carry as the reported compliance issue. Remove unsupported attributions or use existing links. Preserve technical reasons and the approval record; fabricate no evidence. |
| CR-04 — Major | 28, 523 | Retain. Align these statements with line 252: HMAC authenticates the workflow's statement, not Telegram independently. No new signer architecture is needed. |
| CR-05 — Major | 594 | Retain. Describe the disconnected clinical schema's capability, not unestablished active writes. Preserve the no-dual-write decision. |
| CR-06 — Nit | 24 | Retain. Include listener host/port among startup settings; wording change only. |
| CR-07 — Nit | 549 | Retain. Distinguish service-role authority from ordinary JWTs and explain the direct-Postgres credential contract. Remove unsupported leak-likelihood claims. |
| CR-08 — Nit | 534 | Retain. Explain where transition logic lives rather than asserting SQL is inherently harder to test. |
| CR-09 — Nit | 561 | Coordinate with IZO-01. Deleting the caveat does not fix admission. Place the explanation beside the selected policy or remove only redundant wording afterward. |

## Architecture and reuse assessment

Context is sufficient, and the central staging remains justified:

- The existing PostgREST adapter requires an authenticated-user JWT and supplies no direct-Postgres transaction boundary. Replacing it or connecting the clinical identity model would add unnecessary coupling.
- Reuse the safety server's Bearer check, service readiness hook, response boundary, renderer and workflow builders. Existing builder credential references, cloning and overwrite guards remain useful; blanket header deletion still needs the planned change.
- Research caches evict live entries, and domain duplicate checks do not cover every incoming command. Neither replaces the non-evicting ingress replay guard.
- Existing HTTP timeout wrappers do not supply transaction cancellation or uncertain-commit cleanup.
- Exact-text signing, temporary memory/replay limits, coordinated rotation and deferred repository work are already design provisions, not newly applied mitigations.

No Redis service, ORM, vault dependency, per-user account lifecycle or early case schema is warranted by these findings.

## Completion and coverage audit

- Bundled persona 1–74; Zoom-Out Standard 1–60; canonical review skill 1–424.
- Target 1–822: final contiguous coverage 1–300, 301–597, 598–817, 818–822.
- Supplied reports fully read: `zoom_out_report.md` 1–92; `comprehension_report.md` 1–61; `critic_report.md` 1–106.
- Reading list 1–47 and all 47 files completely read. Below, each endpoint denotes coverage 1–EOF for the corresponding entry of `D:/Clinova/egm_review_sources/reading-list.txt`:

```text
01–12 endpoints: 18, 36, 23, 63, 149, 9, 7, 111, 27, 234, 136, 235
13–24 endpoints: 5153, 273, 119, 225, 851, 26, 34, 33, 54, 32, 131, 32
25–36 endpoints: 9, 70, 49, 63, 130, 88, 90, 91, 96, 35, 15, 416
37–47 endpoints: 20, 239, 244, 253, 150, 888, 71, 162, 60, 59, 994
```

Clipped workflow lines were recovered through lossless companions; truncated target output was recovered. Additional source reads:

- `src/health.js` 1–14; `src/patient/extraction.js` 1–131.
- Under `src/integrations/`: `labels/http.js` 1–85, `labels/service.js` 1–56, `openai-patient-extractor.js` 1–31, `rxnorm-service.js` 1–288.
- `src/interactions/engine.js` 1–92.
- Under `tests/`: `database/migrations.test.js` 1–142, `database/supabase.test.js` 1–56, `health.test.js` 1–17, `interaction-engine.test.js` 1–71, `label-retrieval.test.js` 1–136, `rxnorm-service.test.js` 1–242.
- Both migrations: `20261031000100_foundation.sql` 1–65; `20261031000200_clinical_database.sql` 1–328.
- Under `n8n/build/`: `s07_rxnorm.js` relevant range 250–319; `s08_auth_session.js` 1–90; `s41_system_error.js` 1–22.

## Actual search audit

Fourteen `egm_code_search` calls included eight final reconciliation searches. All returned `truncated:false` and `excludedEntries:0`; relevant locations were read. “All four roots” means `src`, `tests`, `n8n/build` and `supabase/migrations`, not the whole repository.

| Theme | Scope / files scanned | Representative terms and outcome |
|---|---|---|
| Foundation APIs | All four / 91 | `createActorAssertionVerifier`, `canonicalActorPayload`, `createMemoryReplayStore`, `withActor`, `createPostgresDatabase`, `assertRuntimeRole`, `checkReadiness`, `createSafetyRuntime`, `createHmac`, `timingSafeEqual`: only existing constant-time Bearer matches; no equivalent foundation APIs. |
| Runtime facilities | `src` / 25 | `replay`, `cache`, `Pool`, `set_config`, `ROLLBACK`, `readinessCheck`, `AbortController`, `jwt`: existing readiness, PostgREST, research caches/timeouts; no equivalent replay/transaction semantics. |
| Configuration/normalization | All four / 91 | `ConfigError`, `PGOPTIONS`, `DATABASE_URL`, `checkServerIdentity`, `jwtPayload`, `TextDecoder`, `rawHeaders`, `getCredentials`: no equivalent database configuration; current decoding is not fatal UTF-8 validation. |
| Tests | `tests` / 15 | `serverFor`, `mkdtemp`, `PGlite`, `spawn`, `now:`, `credential`, `certificate`, `tls`: reusable patterns; no existing signing/TLS suite. |
| Database policy | Migrations / 2 | `role`, `current_setting`, `set_config`, `pg_catalog`, `append_only`: clinical patterns, not the runtime-role/Telegram foundation. |
| Workflow builders/deduplication | `n8n/build` / 49 | `canonical`, `credential`, `dedup`, `structuredClone`, `overwrite`, `staticData`, `Date.now`: reuse builder protections; legacy deduplication/session facilities are not ingress security substitutes. |
| Readiness admission | `src` / 25 | `validToken`, `readinessCheck`, `maxConnections`, `maxPending`, `rateLimit`, `/health`, `/ready`: existing Bearer/liveness facilities; no readiness/admission equivalent. |
| Actor/domain duplicates | All four / 91 | `messageOwners`, `Duplicate message`, `ACTOR =`, `normalizeActor`, `Number.isSafeInteger`, `fatal: true`: existing grammar/domain duplicate checks, not an all-request assertion guard. |

## Limits

The reviewer made no edits, report writes, delegation or code/test execution. Only approved external snapshots and the three supplied stage reports were used; no unsolicited history was retrieved. Live Cloud signing and local foundation verification remain unverified; linked-cloud Supabase verification remains blocked. Historical unsigned runtime results do not satisfy those gates.
