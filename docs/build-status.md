# Integration and safety status

This is an engineering status review, not a clinical certification. **The end-to-end MVP is not operational and must not be used for patient care.** The health server has no clinical, Telegram or webhook endpoints.

| Build stage | Current status | Remaining work |
| --- | --- | --- |
| Architecture | Initial architecture documented | Review deployment, data flows and clinical governance with stakeholders. |
| Supabase schema | Migrations and PGlite tests exist; user reported applying the first two migrations to their development project | Provision appropriate users/roles; verify RLS, grants, review RPC and audit behavior against real Supabase/Auth/PostgREST; establish retention and deletion procedures. No real-patient authorization is implied. |
| RxNorm | Standalone normalization with ambiguity handling and mocked tests | Integrate into a clinical intake workflow and test live endpoints and pharmacist clarification. |
| Patient extraction / renal estimates | Standalone extraction validation and deterministic adult estimates with mocked tests | Authenticated Telegram session/case isolation, pharmacist review UI, real provider integration, independent equation and clinical validation, and separate special-population pathways. |
| OpenFDA / DailyMed | Candidate-only discovery, source metadata, pagination, raw source retention, fallback, timeout/retry/cache and mocked tests. A research-only orchestrator combines RxNorm, labels and the pair engine under mocked network conditions | Validate live service behavior, source applicability and product matching in a real workflow. Candidate ordering does not verify a formulation. |
| AI drug structuring / ingestion | Not implemented | Evidence-linked extraction, validation, conflict handling, duplicate detection, transactional draft ingestion, source licensing and review. Current database status uses `draft`/`verified`, not the plan's exact requested names; reconcile via a reviewed migration rather than silently reinterpreting old records. |
| Interactions | Pair engine and safety behavior with a mockable adapter; no actual interaction dataset | Secure an appropriately licensed source, verify coverage (including combination ingredients), validate native grades and evidence, integrate source-specific queries and evaluate patient context safely. |
| Decision agent / Telegram | Not implemented | Safe source-backed reporting, incomplete/conflict handling, authenticated Telegram access, escaping, splitting, rate limits, buttons and real delivery tests. |
| Feedback updater | Database supports pending feedback and explicit review, but no complete updater or UI | Implement authenticated reply association, version-bound proposed changes, independent approval policy, conflict review, immutable version creation and notification. Review of feedback does not update drug records today. |
| n8n | Plan only; no importable operational workflow | Build workflow, bind service credentials and controlled error handling, and test in an actual n8n instance. |
| Deployment / final audit | Not complete | End-to-end integration, privacy/security assessment, retention, alerting, backups/restore, threat model, independent clinical review and controlled pilot. |

## Security and clinical safety gaps

- A boolean confirmation in a standalone module is not pharmacist authentication or actual approval; never wire it to untrusted callers. Supabase verification requires a user-scoped role, but administrators can grant roles and privileged database operators can bypass RLS. Apply separation-of-duties controls externally.
- Telegram identity-to-Supabase user binding, authorization, webhook authentication, rate limiting and replay protection do not exist. Patient sessions are in memory only and require authenticated case isolation. No patient retention or deletion workflow has been implemented.
- Model-generated extraction can misunderstand or omit information even when quotes match. It remains unverified; an authenticated clinician must review the actual inputs. External AI processing requires explicit privacy and contractual approval. Prompt injection remains a risk.
- Product-specific evidence selection, source conflict adjudication, licensed interaction coverage, a validated patient-specific dosing rule engine, and reviewed reports do not exist. Never infer stability, compatibility, doses or interaction grades from incomplete sources. A label search result, no match, or absence of a table is not proof of safety.
- Remote Supabase migration history does not prove application integration, authorization correctness or clinical readiness. AI structs, review workflow, pharmacist notifications and cached clinical records have not been verified end to end. Provider key rotation, sensitive-data handling and observability controls need deployment-specific testing.
- PostgreSQL owners and service operators are trusted infrastructure and can override audit/RLS; use separate platform auditing and protected backups. Generated source content and database audit histories may contain sensitive or licensed information; policy review is required.

## Verification performed in this workspace

The research orchestrator (`src/research/medication-research.js`) blocks both source lookups when any medication identity is unresolved and rejects a conflicting requested route. It is not an exposed API or operational bot and supplies no clinical interpretation. Tests use Node's built-in runner. Database migration/security tests run with PGlite and Supabase auth shims; external API integrations use mocked HTTP. They do not reproduce actual Supabase Auth/PostgREST, n8n, Telegram, OpenAI or clinical data services. The network-restricted runtime cannot validate end-to-end third-party connectivity. No load test, penetration test, independent clinical audit or real-patient validation has been performed.
