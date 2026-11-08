# Architecture and delivery status

> Synthetic data only; no clinical recommendation path is enabled. The signed, database-gated Stage 1 implementation is a foundation, not persistent storage or a clinically validated deployment. See [integration](phase1-integration.md), the [Stage 1 design](designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md), [runbook](phase1.5-stage1-runbook.md) and [observed evidence / pending gates](phase1.5-stage1-verification.md).

## Implemented foundation

- The unchanged `npm start` Node.js service is health-only; it exposes no clinical, Telegram or webhook endpoints. The separate `npm run start:safety` composition connects the research-only components to restricted synthetic case commands, not to clinical recommendations.
- Deterministic renal calculations and a fail-closed patient-specific dosing gate. Patient extraction, labeling and interaction adapters remain unvalidated for clinical use.
- Supabase migrations for clinical records, source snapshots, RLS, explicit pharmacist confirmation and audit. The user reported applying the first two migrations to a development project; end-to-end database authorization and workflow behavior have not been verified there. The query schema can hold sensitive information but must not be used for real patients before clinical, security and privacy review.
- Automated tests using Node's built-in test runner, PGlite for database behavior and mocked network responses. No vector retrieval pipeline exists yet.

## Current Stage 1 boundaries

```text
Telegram private text → n8n decode/private gate → Crypto v2 credential-backed HMAC
  → HTTP Bearer + five assertion headers → backend assertion/replay verification
  → service allowlist → exact-true Postgres readiness → temporary in-memory cases
  → unchanged restricted status renderer → Telegram safety hold
```

The HMAC binds version, actor, message identity, signing timestamp and exact text. It authenticates the trusted workflow's statement, not a native Telegram signature. A compromised signing credential/workflow can forge actors; webhook authentication and editor access still need deployment verification. One process holds at most 10,000 live replay keys, does not evict them or admit automatic retries, and loses them on restart.

The backend alone owns the direct `pg` pool, with discrete protected configuration, verified remote TLS, a dedicated membership-free `clinova_runtime` role and transaction-local actor context for future repository code. Startup and each case operation require its catalog/privilege readiness probe. The public liveness endpoint never touches the database; authenticated `/ready` permits only two concurrent checks without queuing. None of these checks stores cases or proves case RLS, audit or restart persistence.

The existing clinical `src/db/supabase.js` path uses a public key plus an authenticated Supabase user JWT. It remains separate and is not reused for case storage. Stage 1 grants no clinical-table access, adds no migration/repository, and does not send a database password to n8n. Local runtime-role SQL verification and the operator negatives passed on PostgreSQL 17.11; the operator accepted Stage 1 on 2026-11-08, with Cloud publication/delivery operator-reported. Imported/saved workflow state is not publication.

## Broader clinical architecture — future, not the current graph

Telegram → authenticated n8n workflow → authenticated application services → validated retrieval, calculation and safety modules → Supabase. External APIs sit behind separate adapters.

- **n8n orchestrates** routing, calls, human-review handoffs and delivery. It must not own clinical calculations, RxNorm normalization, database authorization or clinical decision rules. Those belong in versioned, independently testable services; workflows should contain no duplicated medical logic. Retry policy is operation-specific: Stage 1 signed case HTTP requests explicitly have **no automatic retry**.
- **Feedback is not approved knowledge.** Store proposed corrections separately, preserve source and submitter, and require explicit authorized pharmacist approval tied to the exact proposed version. Accepted feedback is not itself a published clinical change. Preserve previous versions, conflicts and audit events; never silently overwrite verified data. The complete update and review UI is not yet implemented.
- **Labeling sources have limits.** OpenFDA and DailyMed are valuable official labeling sources, but are not comprehensive substitutes for dedicated IV compatibility, stability and interaction references. Use appropriately licensed and clinically approved sources when required. If applicable evidence is missing, unavailable, conflicting or restricted by licensing, report that rather than guessing or claiming no interaction. Lexicomp grades must come from an appropriately licensed source that explicitly supplies them; do not translate another source's severity scale into those grades.

## Future hybrid retrieval: structured SQL + evidence RAG

This is a design requirement, **not an implemented RAG feature**. For each query:

1. Normalize and, where needed, clarify medication identity. Resolve applicable product, formulation, route, indication and patient context explicitly; do not silently choose among candidates.
2. Query structured, versioned records using exact identifiers and deterministic filters. Renal cutoff selection and interaction-pair lookup must use validated structured rules and exact SQL predicates—not vector similarity, an LLM, or an approximate match. Missing inputs, unsupported populations, conflicting versions and missing rules must block patient-specific recommendations or be explicitly reported.
3. Retrieve linked source documents and evidence passages alongside structured results. A future vector index may help find **additional candidate passages**, but must be scoped by identity, product applicability, authorization, version and source, and must not bypass exact lookups, source coverage checks, or pharmacist review. It is not evidence of truth or proof of no result.
4. Present structured facts, quoted source support and AI interpretation as distinct items. Preserve source identifiers, product/version, source publication date where available, retrieval date, review status and any conflict. A citation must point to the passage supporting the particular claim; no silent conflict resolution or cross-product generalization.

Future embeddings must reference source-specific passages and honor access controls, provenance, source licenses, retention and deletion rules. Similarity scores must never determine a dose, renal threshold, interaction grade, compatibility or verification status. Absence of a vector hit must not be treated as absence of evidence or absence of an interaction.

## Release gates

Before clinical use: approved sources and licensed coverage; product-specific evidence matching and versioning; safety-reviewed intake and unit conversion; deterministic tested decision rules; a reviewed, authenticated pharmacist approval interface; auditing; security, privacy and clinical validation; operational monitoring. An LLM is not a source or a clinical safety gate. Avoid sending patient data to third parties until privacy and contractual review is complete.
