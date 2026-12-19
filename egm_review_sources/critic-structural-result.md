# Stage 7 — Independent structural reviewer result

- Reviewer: `egm-structural`; fresh foreground session `ses_e5352f3c2ffeE6gdCQ5uKmXPHM`.
- Target: `D:/Clinova/docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md`.
- Active scope: 1–597; 598–822 read as context.
- Standard: bundled `resources/document_standards/feature-spec-standard.md`.
- Result: **COMPLETE — one Major finding**. All required files were read completely, including lossless recovery of clipped JSON lines. No files were changed or code/tests executed.
- This is one completed reviewer result, not the synthesized Stage 7 report.

## Findings

### egm-structural-1-1 — Major: Attributed rejections lack decision links

**Affected scope:** “Alternatives Considered,” 502, 511, 534, 543, 549, 569, 575 and 591.

These entries attribute rejection to the author without linking the underlying issue, discussion or PR. The standard's Alternatives Rule, lines 19–21, requires linked evidence for attributed maintainer rejections.

Concrete technical rationales are present; this is a provenance/link-compliance gap, not missing alternatives. The narrative approval record at lines 804–818 supplies no qualifying links.

**Correction:** Add supporting decision links or remove the personal attribution while retaining the technical rationale.

No other active-scope heading-hierarchy or Markdown-formatting discrepancies were found. The standard requires applicable content coverage—not exact heading names or a fixed order. Distributed risks and mitigations therefore do not constitute a missing-header violation.

## Active-scope heading map

```text
H1  Phase 1.5 / Stage 1: Signed Telegram Actor Assertion and Direct Postgres Foundation (1)
  H2  Overview (9)
  H2  The Problem (20)
  H2  Goals (30)
  H2  Non-Goals (44)
  H2  Open Questions (56)
  H2  Critical User Journeys (CUJs) (63)
    H3  CUJ 1: Authorized private message reaches the case service (65)
    H3  CUJ 2: Duplicate, stale, altered or forged assertion is rejected (71)
    H3  CUJ 3: Database foundation fails closed (77)
    H3  CUJ 4: Transaction-local actor isolation and cleanup (83)
    H3  CUJ 5: Cloud preflight stops on an unsupported runtime (89)
  H2  Technical Plan (Architecture) (95)
    H3  System context (97)
    H3  Ingress assertion (174)
      H4  Canonical payload (176)
      H4  HTTP contract (203)
      H4  n8n Cloud signing mechanism (226)
      H4  Replay handling (254)
    H3  Backend verification (271)
    H3  Direct Postgres foundation (317)
      H4  Configuration contract (319)
      H4  Role model (350)
      H4  Startup and readiness role check (363)
      H4  Bounded pool (381)
      H4  Transaction helper (397)
      H4  Timeout budget (439)
    H3  Service integration and failure behavior (457)
    H3  Scope boundary for Stage 1 (485)
  H2  Alternatives Considered (497)
    H3  Ingress assertion (499)
    H3  Database access (531)
    H3  Replay and verification (563)
    H3  Deferred to later stages (580)
```

The active scope contains five closed fenced blocks and seven structurally valid tables. No heading levels are skipped.

## Complete read audit

Ranges describe complete coverage across the review, including checkpointed reads.

- Bundle root: `C:/Users/Administrator/.config/opencode/egm-v2/clinova-a912b4f/bundle/`.
- `agents/structural.md`: 1–65; `resources/document_standards/feature-spec-standard.md`: 1–39.
- Project root: `D:/Clinova/`.
- Target: 1–822; audited 1–597, with 598–822 used only as context/cross-references.
- `egm_review_sources/reading-list.txt`: 1–47.

| List entry | File | Lines read |
|---:|---|---:|
| 1 | `package.json` | 1–18 |
| 2 | `package-lock.json` | 1–36 |
| 3 | `.env.example` | 1–23 |
| 4 | `src/api/server.js` | 1–63 |
| 5 | `src/api/workflow-service.js` | 1–149 |
| 6 | `src/api/start.js` | 1–9 |
| 7 | `src/server.js` | 1–7 |
| 8 | `n8n/build/s01_route_incoming.js` | 1–111 |
| 9 | `n8n/build/generator.mjs` | 1–27 |
| 10 | `n8n/clinova-workflow.json` | 1–234 + companion 45 |
| 11 | `n8n/build/cloud-export.mjs` | 1–136 |
| 12 | `n8n/cloud-ready-workflow.json` | 1–235 + companion 46 |
| 13 | `n8n/cloud-current-workflow.json` | 1–5153 + companion 47 |
| 14 | `tests/workflow-integration.test.js` | 1–273 |
| 15 | `tests/n8n-cloud.test.js` | 1–119 |
| 16 | `tests/phase1-safety.test.js` | 1–225 |
| 17 | `n8n/build/harness.mjs` | 1–851 |
| 18 | `n8n/build/validate-workflow.mjs` | 1–26 |
| 19 | `README.md` | 1–34 |
| 20 | `docs/architecture.md` | 1–33 |
| 21 | `docs/database.md` | 1–54 |
| 22 | `docs/supabase-setup.md` | 1–32 |
| 23 | `docs/phase1-integration.md` | 1–131 |
| 24 | `docs/build-status.md` | 1–32 |
| 25 | `n8n/README.md` | 1–9 |
| 26 | `n8n/docs/CLOUD_SETUP.md` | 1–70 |
| 27 | `n8n/docs/CREDENTIALS_SETUP.md` | 1–49 |
| 28 | `n8n/docs/ENVIRONMENT_VARIABLES.md` | 1–63 |
| 29 | `n8n/docs/NODE_CONFIGURATION.md` | 1–130 |
| 30 | `n8n/docs/DATABASE_CONNECTION.md` | 1–88 |
| 31 | `n8n/docs/TESTING.md` | 1–90 |
| 32 | `src/db/supabase.js` | 1–91 |
| 33 | `src/patient/case-session.js` | 1–96 |
| 34 | `n8n/build/s43_restricted_status.js` | 1–35 |
| 35 | `supabase/seed.sql` | 1–15 |
| 36 | `supabase/config.toml` | 1–416 |
| 37 | `.gitignore` | 1–20 |
| 38 | `concepts_brief.md` | 1–239 |
| 39 | `docs/designs/phase-1.5-persistent-case-storage.md` | 1–244 |
| 40 | `n8n/docs/PHASE1_RUNTIME_TEST_REPORT.md` | 1–253 |
| 41 | `egm_review_sources/n8n-code-node.md` | 1–150 |
| 42 | `egm_review_sources/CryptoV2.node.ts` | 1–888 |
| 43 | `egm_review_sources/Crypto.credentials.ts` | 1–71 |
| 44 | `egm_review_sources/node-postgres-ssl.md` | 1–162 |
| 45 | `egm_review_sources/clinova-workflow.json.long-lines.txt` | 1–60 |
| 46 | `egm_review_sources/cloud-ready-workflow.json.long-lines.txt` | 1–59 |
| 47 | `egm_review_sources/cloud-current-workflow.json.long-lines.txt` | 1–994 |

Companions recovered canonical export lines 38/123, Cloud-ready export lines 38/124, and all supplied long-line fragments for the current Cloud export. Other response truncation was recovered through continuation reads. External-source inspection used only the supplied local snapshots. No required reads remain incomplete.
