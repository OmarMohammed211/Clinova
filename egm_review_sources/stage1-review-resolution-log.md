# Stage 1 Review Resolution Log

- Target: `phase-1.5-stage1-actor-assertion-postgres-foundation.md`
- Review baseline: `consolidated_review_report.md` (2026-11-07)
- Resolution authorization: user selected Option 1 — resolve findings with agent.
- Resolution date: 2026-11-07
- Target SHA-256 after edits: `b210a04805458f5cd261a2b1d4e9e6d12a5c734b635bfd83624ae62799ddbbd2`
- Result: **22/22 consolidated findings addressed in the design draft; 0 contested; 0 declined.** This is a document-resolution result, not implementation or verification evidence.

## Dispositions

| Finding | Disposition | Resolution applied |
|---|---|---|
| C-01 | Accepted | `/ready` is Bearer-gated before DB work and has a non-queuing, per-process cap of two concurrent checks; excess requests fail generically before pool acquisition. Added failure and burst/slow-DB test requirements. `/health` remains DB-free. |
| C-02 | Accepted, tightened | Added effective relation/sequence privilege checks across user-defined schemas, including direct, `PUBLIC`, and membership-reachable grants. Function `EXECUTE` is not blanket-denied because of PostgreSQL's default `PUBLIC` grant; platform/security-definer function calls are prohibited. Added negative-test coverage. |
| C-03 | Accepted | Timestamp source is the decoder signing clock (`Math.floor(Date.now() / 1000)`), not Telegram message time; added a fixture requirement with differing message and signing times. |
| C-04 | Accepted | Clarified that status classes remain externally distinguishable, but response bodies expose no detailed reason, signature, secret, authorization header, or message text. |
| C-05 | Accepted | Added `assertion_body_invalid` for missing/non-string fields, missing/non-string/overlong text, and unpaired surrogates; added test coverage. |
| C-06 | Accepted with explicit limitation | Defined a case-insensitive reserved-role name screen and explained that Supabase Auth pharmacist users are email identities, not Postgres login roles. The screen is explicitly not identity proof. |
| C-07 | Accepted | Removed unsupported “rejected by author” attributions while retaining technical rationales; recorded the author approval-session provenance and completed review in the handoff table. No issue links were fabricated. |
| C-08 | Accepted | Reworded the HMAC guarantee as binding the workflow-asserted actor/message identity; clarified that only the selected six-field payload also binds exact command text. |
| C-09 | Accepted | Changed the `clinical_queries` statement from an observed active write to a legacy-schema capability; states the current safety service writes nothing to the database. |
| C-10 | Accepted | Tightened runtime membership to an empty transitive membership set; any required exception stops for operator decision. |
| C-11 | Accepted | Kept guarantees in the architecture section and moved exact pool options and transaction sequence to implementation task 5 as the normative implementation location. |
| C-12 | Accepted | Bound `withActor` validation to the canonical decimal Telegram user-ID grammar (1–20 digits, no leading zero). |
| C-13 | Accepted | Replaced the unexplained ordinal “third writable copy” with a direct description of duplicate writable case state and consistency obligations. |
| C-14 | Accepted | Clarified wrong-password testing as a startup/new-connection case; distinguishes it from post-start role/privilege revocation checks. |
| C-15 | Accepted | Corrected startup configuration description to include listener host and port. |
| C-16 | Accepted | Corrected credential rationale: service-role bypass, and JWT/API-key versus direct PostgreSQL password-authenticated `LOGIN` credential mismatch. Removed unsupported leak-likelihood claim. |
| C-17 | Accepted | Replaced the vague SQL testing comparison with the concrete consequence of moving transition logic into SQL functions and database-level tests. |
| C-18 | Accepted | Removed the detached capacity caveat; its operational meaning is now stated with the `/ready` admission policy under C-01. |
| C-19 | Accepted, conditional | Named `saveManualExecutions` and `saveExecutionProgress` as candidate settings only. Live preflight must record which are honored; an unsupported required setting is a blocker, not a silent omission. |
| C-20 | Accepted | Added a bounded disposable real-driver test: `maxUses: 3`, `max: 1`, five sequential read-only exchanges, and exactly two `connect` events/connections expected. Failure to honor `maxUses` is a blocker. |
| C-21 | Accepted | Pinned shared placeholder credential ID/name constants and the fixed unconfigured summary line plus `wf.meta.unconfiguredActorCredential` flag and exit behavior. |
| C-22 | Accepted | Required the test harness to reuse one static-data object across sequential decoder invocations for genuine deduplication testing. |

## Validation performed on the edited document

- Confirmed the old unauthenticated `/ready` wording is absent from both the architecture description and implementation task.
- Confirmed `assertion_body_invalid`, relation/sequence privilege checks, application-object negative tests, candidate n8n persistence settings, the `maxUses` live test, placeholder metadata, and sequential shared-static-data requirement are present.
- Confirmed unsupported “Rejected by author” attributions are absent.
- Confirmed the clinical-recommendations hold and live Cloud preflight caveat remain in the document.
- Re-read the edited sections and computed the SHA-256 above.

## Not performed / standing gates

- No application code was changed; no dependency installation or test suite was run.
- No live n8n Cloud capability probe was run. Crypto v2 credential-backed signing remains a mandatory pre-implementation gate. Candidate workflow persistence setting names must be verified against the actual Cloud runtime.
- No local Supabase/Postgres provisioning or real-driver `maxUses` test was run. The `maxUses` check is a new acceptance requirement, not a passed result.
- No linked-cloud Supabase verification, workflow publication, Telegram delivery, or production deployment was performed.
- Synthetic data only; clinical recommendations remain disabled.

The target is now a **review-resolved design draft**, not an implementation-approved or production-ready system. The original consolidated review report remains the immutable review baseline; this log records the dispositions applied after the user's Option 1 authorization.
