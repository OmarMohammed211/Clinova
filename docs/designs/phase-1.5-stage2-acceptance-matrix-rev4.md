# Phase 1.5 / Stage 2 — Acceptance Matrix

* **Companion to:** `docs/designs/phase-1.5-stage2-persistent-case-storage-rev9.md` (revision 9)
* **Status:** Revision 4, issued 2026-12-29 with design revision 9; approval is recorded in the freeze record. OD-3 decided as Option A (A-plain). No requirement is accepted. Test results are kept in `docs/evidence/`.
* **Date:** 2026-11-10 (revision 2); 2026-12-29 (revisions 3 and 4)
* **Scope:** Design acceptance criteria only. Nothing here authorizes implementation, a migration, a workflow change, a credential, a database change or a deployment.

## 1. Purpose

This matrix is the contract between the design and its verification. Every normative requirement in the design has one row. A row is not a claim that the requirement is met; it names **how it will be proven** and **which gate must produce the evidence**.

Two rules govern it:

1. **No requirement is marked passed here.** The only statuses are `test`, `review`, `blocked` and `partial`. A row becomes accepted only when the named test or review artifact exists and the operator records it in §22.
2. **A requirement with no executable test is not silently dropped.** It is either `review` — accepted by explicit design review — or `blocked`. Nothing is inferred from neighbouring rows.

## 2. Status vocabulary

| Status | Meaning | What closes it |
|---|---|---|
| `test` | Executable test required | The named test passes in the named environment and stores an artifact |
| `review` | Document or code inspection only | The named reviewer records the finding; no runtime behaviour is claimed |
| `partial` | One clause is tested, another is review-only | Both halves recorded separately |
| `blocked` | Cannot be verified until an open decision resolves | OD-3 decided, then the row is re-issued |

`Env` uses the design's environments: **E1** unit, **E2** real PostgreSQL, **E3** two-connection concurrency, **E4** fault injection, **E5** mutated privilege set, **E6** static scan.

Test IDs (`S2-T-*`) are defined in design §13. Where a test is reused with a different assertion, the matrix states the assertion; it never reuses a test ID to mean something else.

## 3. Environments and test index

| Family | IDs | Environment |
|---|---|---|
| Unit | S2-T-U01 … U06 | E1 |
| Integration | S2-T-I01 … I12 | E2 |
| Privilege and RLS negatives | S2-T-P01 … P15 | E2, E5 |
| Concurrency | S2-T-C01 … C12 | E3 |
| Failure injection | S2-T-F01 … F08 | E4 |
| Retention | S2-T-R01 … R09 | E2, E3 |
| Deadline | S2-T-D01 … D04 | E4 |
| Ingress and payload | S2-T-N01 … N05 | E1, E6 |
| Envelope | S2-T-A01 … A05 | E1 |
| Hygiene | S2-T-H01 … H04 | E6 |
| Invariants | S2-T-V01 … V06 | E1, E2 |

The database-behaviour rule applies to every `E2`/`E3` row: a mock or PGlite result does not satisfy it (design §13.1, S2-TS-01/02).

## 4. Coverage summary

Counts are stated in §21. The design has **116** `S2-*` requirement IDs: ID 14, DB 9, SEC 10, OPS 5, TX 9, CF 9, AU 7, RT 7, ER 8, TM 7, TS 11, GT 8, OP 8, OD 4.

---

## 5. Matrix A — schema and storage (`S2-DB`)

| ID | Requirement (compressed) | Design § | Verification | Env | Gate | Status |
|---|---|---|---|---|---|---|
| S2-DB-01 | `case_store` is a non-exposed schema owned by `clinova_case_owner` | §5.1 | S2-T-I01; run the five-part isolation proof of §5.1 on plain PostgreSQL: schema grants, every grantee inside it, effective privileges of every other role, role membership, and forced RLS with policy roles; confirm that `pg_class.relowner` is the owner role | E2 | G2 | test |
| S2-DB-02 | `cases` holds one authoritative revision, log revision, pending tuple, resolutions, reconciliation, product and snapshot binding | §5.2, §5.9 | S2-T-I06 and S2-T-V01/V02; assert every state field is updatable by exactly one statement family | E2 | G2 | test |
| S2-DB-03 | `case_messages` is ordered by `message_seq`, unique per actor/message, and composite-FK bound to the case owner | §5.3 | S2-T-I06, S2-T-C06, S2-T-V02; assert ordering and gap-freeness under concurrent confirmation | E2, E3 | G2 | test |
| S2-DB-04 | `case_events` uses a non-null composite `(case_id, actor_key)` deferred FK | §5.4 | S2-T-I08; insert a claim without the case row and assert failure at COMMIT, not at statement time | E2 | G2 | test |
| S2-DB-05 | `case_audit` is append-only, token-free, and survives case deletion | §5.5 | S2-T-P01, S2-T-I11 and S2-T-R02; delete a case and assert its audit rows remain | E2 | G2 | test |
| S2-DB-06 | `retention_runs` records each privileged purge and the operator's `session_user` | §5.7 | S2-T-R04; assert `performed_by` equals the operator login, not the function owner | E2 | G2 | test |
| S2-DB-07 | Every current in-memory field is mapped or explicitly dropped | §5.9 | Review the §2.2 inventory against the §5.9 mapping table; every dropped field is listed with a reason | — | G1 | review |
| S2-DB-08 | State transitions invalidate resolutions, reconciliation and snapshot exactly as specified | §5.10 | Execute each command's transition and assert the invalidation set; S2-T-I06 plus the transition table | E2 | G5 | test |
| S2-DB-09 | `denial_counters` is actor- and window-keyed, carries no case or clinical value, and is not a receipt | §5.6 | S2-T-C07 and a column-inventory assertion: no `case_id`, no text, no `update_id` | E2 | G2 | test |

## 6. Matrix B — identity, idempotency and replay (`S2-ID`)

| ID | Requirement (compressed) | Design § | Verification | Env | Gate | Status |
|---|---|---|---|---|---|---|
| S2-ID-01 | Event identity is `(actor_key, update_id)`; `telegram_message_id` is separate and nullable | §4.3, §5.4 | S2-T-I01 and S2-T-C01 variant: same pair with a different message id yields `event_conflict`, not a second row | E2, E3 | G2, G5 | test |
| S2-ID-02 | The v2 assertion covers `update_id`, `update_kind`, `message_id`, callback data and text | §2.1, §4.3 | S2-T-N01, S2-T-U02, S2-T-U04 and S2-T-V06; change one field at a time and assert the digest changes and verification fails | E1 | G4 | test |
| S2-ID-03 | Authentication is stateless; no in-memory replay store in the production path | §4.3 | S2-T-H01 static scan plus S2-T-C01; a duplicate update is answered from the receipt, not from memory | E1, E2 | G4, G5 | test |
| S2-ID-04 | Claim and completion of a receipt occur in the same transaction as the mutation | §4.4, §5.4 | S2-T-I06 and S2-T-F01; kill mid-transaction and assert neither receipt nor mutation exists | E2, E4 | G5 | test |
| S2-ID-05 | A digest mismatch for an existing identity is a conflict and applies nothing | §4.4 | S2-T-U04 plus S2-T-C01 with altered `text`; assert `event_conflict`, unchanged revision, no message row | E1, E2 | G5 | test |
| S2-ID-06 | Missing, foreign or purged cases create no receipt | §4.4 | S2-T-I04, S2-T-C09 and S2-T-R08; assert zero `case_events` rows after the denial | E2, E3 | G5 | test |
| S2-ID-07 | Denial audit is caller-scoped, committed, and not readable by the caller | §4.4, §9 | S2-T-P01 plus S2-T-C07; the row exists with the actor, and the runtime cannot `SELECT` it | E2 | G5, G6 | test |
| S2-ID-08 | An uncertain commit is never auto-retried; a later same-identity retry returns the recorded outcome | §4.5 | S2-T-F02; terminate after COMMIT, assert `service_unavailable` and recovery on retry | E4 | G5 | test |
| S2-ID-09 | `check`, `assess` and `renal` are not receipted and write no clinical outcome | §4.3, §5.4 | Replay each read; assert zero `case_events` rows and that no payload key outside the four permitted appears | E2 | G5 | test |
| S2-ID-10 | Receipt payload is limited to `status`, `case_id`, `revision`, `kind`; token and clinical values are forbidden by constraint | §5.4 | S2-T-I10; direct insert with `confirmation_token` or a clinical key must violate a constraint | E2 | G2 | test |
| S2-ID-11 | An expired case is decided on the locked row and yields an audited `case_expired` receipt; never conflated with missing | §4.4, §5.2 | S2-T-I07 and S2-T-C03; after the lock, cross `expires_at` and assert `case_expired` plus audit | E2, E3 | G5 | test |
| S2-ID-12 | Every v2-signed field is either header-carried and matched to the body or body-carried and signed; no signed field is uncompared | §2.1, §4.4 | S2-T-U03 and S2-T-N03; mismatch each header against its body counterpart | E1 | G4 | test |
| S2-ID-13 | Expiry uses `clock_timestamp()` after the row lock and in the mutation predicate; `now()` is never used for authorisation | §4.4, §6.8 | S2-T-C03 and S2-T-I07; B must start before expiry, block, and then observe expiry | E3 | G5 | test |
| S2-ID-14 | Repeated denial is bounded by a durable per-actor counter: 60-second window, threshold 10, 429, no receipt, no existence signal | §4.12, §5.6 | S2-T-C07, S2-T-A02 and S2-T-R07 | E2, E3 | G5 | test |

## 7. Matrix C — transactions and concurrency (`S2-TX`)

| ID | Requirement (compressed) | Design § | Verification | Env | Gate | Status |
|---|---|---|---|---|---|---|
| S2-TX-01 | Four transaction shapes; no transaction spans two cases | §7.1 | S2-T-I06, S2-T-I08 and S2-T-C04; instrument the repository and assert a single case id per transaction | E2, E3 | G5 | test |
| S2-TX-02 | Case row is locked before the receipt is claimed; missing/foreign cases never claim | §7.2 | S2-T-C01 plus S2-T-I04; assert lock acquisition order in the statement log | E3 | G5 | test |
| S2-TX-03 | Mutation, audit and receipt completion are one transaction; no receipt survives without a decision | §7.2 | S2-T-I06, S2-T-V04 and S2-T-V05 | E2 | G5 | test |
| S2-TX-04 | CAS predicates include revision, the pending tuple and current database expiry | §7.2, §4.4 | S2-T-C04, S2-T-C05 and S2-T-C03 | E3 | G5 | test |
| S2-TX-05 | One savepoint, used only for the message-ownership unique violation; all other constraint failures abort | §7.7 | S2-T-C06 (recovery) and S2-T-F06 (abort); assert exactly one savepoint in the statement log | E3, E4 | G5 | test |
| S2-TX-06 | `READ COMMITTED`; no internal retry; no serialization/deadlock retry loop | §7.6 | Assert the configured isolation level and that an injected `40001` surfaces as `service_unavailable` with no retry | E2, E4 | G5 | test |
| S2-TX-07 | `/case_new` claims on the receipt key first, relying on the deferred composite FK | §7.3 | S2-T-I08 and S2-T-C02 | E2, E3 | G5 | test |
| S2-TX-08 | Every statement family is executable with exactly the §6.2 grants, including `SELECT … FOR UPDATE` via column-level `UPDATE` | §7.8 | S2-T-I03 and S2-T-I05; execute each literal statement as `clinova_runtime` | E2 | G5 | test |
| S2-TX-09 | `/case_new` refuses an actor at 20 live cases, as `invalid_input` with audit reason `case_limit_reached` and no receipt; soft only under same-actor concurrency | §7.3 | S2-T-I09 and S2-T-C10; seed 20 live cases and assert no case row and no receipt is created, and that a repeat of an earlier success still returns its case | E2, E3 | G5 | test |

## 8. Matrix D — confirmation lifecycle (`S2-CF`)

| ID | Requirement (compressed) | Design § | Verification | Env | Gate | Status |
|---|---|---|---|---|---|---|
| S2-CF-01 | One pending operation per case, enforced by schema and CAS | §8.1 | S2-T-C05, S2-T-V03 plus a direct constraint test: insert each of the 14 partial combinations of `pending_kind`, `pending_revision`, `pending_payload` and `pending_created_at` (all except none set and all set), with `pending_revision` equal to `revision` where it is set, and expect `23514` every time, including the one with only `pending_created_at` missing; confirm that the none-set and all-set rows are accepted | E2, E3 | G2, G5 | test |
| S2-CF-02 | Confirmation binds actor, case, revision, kind and the server-stored payload; under A there is no credential predicate | §8.2, §8.5 | S2-T-C04; attempt each mismatch and assert refusal; assert the applied payload equals the stored one | E3 | G5 | test |
| S2-CF-03 | OD-3 decided as A on 2026-11-10; credential withheld; B1 recorded as incompatible with durable staging recovery | §8.3 | Review the decision record; assert no credential field exists in the envelope, schema or grammar | — | G1 | review |
| S2-CF-04 | Under A no credential is generated, transmitted, stored or compared; the 128-bit, constant-time and no-plaintext rules are retained for a future B-form | §8.4 | S2-T-H02 scanning captured envelopes and logs; S2-T-N05; S2-T-A04, a tokenless confirmation accepted and one with a token refused; a credential-shaped value anywhere is a defect | E1, E6 | G5, G7 | test |
| S2-CF-05 | Single use is enforced by clearing pending in the same transaction as the mutation | §8.4 | S2-T-C04; the second confirm fails the CAS rather than a used-token lookup | E3 | G5 | test |
| S2-CF-06 | The replay matrix holds for every command and every durable state | §8.6 | S2-T-C01, S2-T-C09, S2-T-C12, S2-T-F02 and the §8.6 table executed row by row | E2, E3, E4 | G5 | test |
| S2-CF-07 | Staging recovery after an uncertain commit holds: a same-identity retry returns revision and kind, and confirmation needs no secret | §8.7 | S2-T-F02 applied to a staging command; assert the retry returns `confirmation_required` with revision and kind | E4 | G5 | test |
| S2-CF-08 | `cancel <revision>` clears the pending operation, applies nothing and increments `revision` by one, so no earlier confirmation can apply to a later change | §7.2, §8.1, §8.5 | S2-T-C11 (race), S2-T-C12 (replay), S2-T-A05 (envelope) and S2-T-U01 (grammar); the policy is the DEC-07 record | E1, E3 | G5, G7 | test |
| S2-CF-09 | HMAC-key rotation consequences are defined; no confirmation secret exists under A | §8.4 | Review §8.4 and §15.4; no credential expiry exists to manage | — | G1 | review |

## 9. Matrix E — audit (`S2-AU`)

| ID | Requirement (compressed) | Design § | Verification | Env | Gate | Status |
|---|---|---|---|---|---|---|
| S2-AU-01 | Audit is append-only for the runtime: insert only, no read policy | §9.6, §6.4 | S2-T-P01 and S2-T-P13; assert no runtime `SELECT`, `UPDATE` or `DELETE` policy exists | E2 | G2, G6 | test |
| S2-AU-02 | Audit is atomic with the decision it records; denials, snapshots and purges are atomic with their own writes | §9.2 | S2-T-F01, S2-T-F06 and S2-T-R04; abort each transaction and assert the audit row is absent | E2, E4 | G5 | test |
| S2-AU-03 | Pre-database and database-unavailable events are explicitly outside the audit guarantee | §9.2 | Review the claim against the implementation boundary; assert that a malformed-body rejection writes no audit row | — | G1 | review |
| S2-AU-04 | `change_kind`, `outcome` and `reason_code` are closed vocabularies | §9.3, §9.5 | S2-T-I11 for the database values; unit assertion for the application reason list | E1, E2 | G2, G5 | test |
| S2-AU-05 | Audit never stores text, credentials, clinical values or arbitrary prose | §9.4 | S2-T-H03 plus a column inventory: no free-text column, `field_name` bounded by pattern | E6 | G2 | test |
| S2-AU-06 | Audit retention is 30 days after expiry, 31 days for pre-case rows, 1 year for the purge record | §9.3, §10.3 | S2-T-R06; seed the three classes and assert `retain_until` values | E2 | G5 | test |
| S2-AU-07 | There is no service read path to audit; tamper evidence is limited to the owner trust boundary | §9.6 | Review the route table and the readiness probe; assert no endpoint issues a `SELECT` on `case_audit` | — | G6 | review |

## 10. Matrix F — expiry and retention (`S2-RT`)

| ID | Requirement (compressed) | Design § | Verification | Env | Gate | Status |
|---|---|---|---|---|---|---|
| S2-RT-01 | TTL is fixed at creation, default 30 minutes, maximum 24 hours, never slid by confirmation | §10.1 | S2-T-U06, S2-T-I12 and S2-T-P04 (the runtime cannot update `expires_at`); assert `expires_at` is unchanged by a confirmation | E1, E2 | G2, G5 | test |
| S2-RT-02 | Expiry uses `clock_timestamp()` and does not delete the row | §10.2 | S2-T-I07; assert the row still exists after an expired read | E2 | G5 | test |
| S2-RT-03 | Case data is retained 30 days after expiry; audit matures on the same boundary | §10.3 | S2-T-R02 and S2-T-R06 | E2 | G5 | test |
| S2-RT-04 | Purge batches with `SKIP LOCKED`, deletes children explicitly for exact counts, and never exposes a half-deleted case | §10.4 | S2-T-R02, S2-T-R03 and S2-T-C08/C09 | E2, E3 | G5, G8 | test |
| S2-RT-05 | Cutoff guard rejects a shorter retention; one run row per successful run; `failed` is reserved and never written | §10.4, §10.5 | S2-T-R01, S2-T-R04 and S2-T-R05 | E2 | G5 | test |
| S2-RT-06 | Purge overdue and backlog are detectable without a failure row | §10.5, §10.6 | S2-T-R09; induce both conditions and assert the external alert | E2, E4 | G8 | test |
| S2-RT-07 | Denial counters live one day; retention runs are kept | §10.3 | S2-T-R07 and S2-T-R04 | E2 | G5 | test |

## 11. Matrix G — security and privilege (`S2-SEC`)

| ID | Requirement (compressed) | Design § | Verification | Env | Gate | Status |
|---|---|---|---|---|---|---|
| S2-SEC-01 | Owner, runtime and purge roles are separate with empty runtime membership | §6.1 | S2-T-P11 | E2, E5 | G2, G6 | test |
| S2-SEC-02 | Readiness checks the exact expected-privilege matrix and fails on under- and over-grant | §6.2, §6.6 | S2-T-P08, S2-T-P09, S2-T-P14 (`MAINTAIN`) and S2-T-P15 (any unexpected role) | E5 | G6 | test |
| S2-SEC-03 | Runtime `UPDATE` is column-restricted; identity, actor and expiry columns are immutable | §6.3 | S2-T-P04 and S2-T-P02; assert `UPDATE cases SET actor_key = …` and `UPDATE cases SET expires_at = …` both fail | E2 | G2, G6 | test |
| S2-SEC-04 | RLS is enabled and forced with actor-scoped policies; audit has no read policy | §6.4 | S2-T-I04, S2-T-P13 and S2-T-P01 | E2 | G2 | test |
| S2-SEC-05 | Actor context is transaction-local and cannot leak through the pool | §6.5 | S2-T-I03 plus two sequential requests for different actors on one pooled connection; assert zero cross-rows | E2 | G5 | test |
| S2-SEC-06 | Readiness also checks RLS posture and the purge boundary | §6.6 | S2-T-P05 and S2-T-P12 | E5 | G6 | test |
| S2-SEC-07 | The purge function is owner-executed, `search_path`-fixed, `PUBLIC`-revoked and unreachable by the runtime | §6.10 | S2-T-P05, S2-T-P12 and S2-T-H04 | E2, E6 | G2, G6 | test |
| S2-SEC-08 | All repository values are bind parameters; identifiers are constants | §6.7 | S2-T-H01 plus review of every repository statement for interpolation | E6 | G5 | partial |
| S2-SEC-09 | PostgreSQL-enforced and application-enforced controls are explicitly separated | §6.8 | S2-T-P04 (database control) and S2-T-C04 (application predicate) demonstrate the split | E2, E3 | G5 | test |
| S2-SEC-10 | Readiness names the two permitted sequences, requires `clinova_purge` to be the only non-owner grantee with `EXECUTE` on the purge function, and asserts explicit negatives on the named internal schemas | §6.2, §6.6 | S2-T-P07, S2-T-P10, S2-T-P12 and S2-T-P15; `auth` is checked in full as a project schema, not skipped | E5 | G6 | test |

## 12. Matrix H — failure handling (`S2-ER`)

| ID | Requirement (compressed) | Design § | Verification | Env | Gate | Status |
|---|---|---|---|---|---|---|
| S2-ER-01 | The public status set is closed and includes `rate_limited` with a validated `retry_after` | §11.1 | S2-T-A01, S2-T-A02, S2-T-A04, S2-T-A05 and S2-T-U05 | E1 | G7 | test |
| S2-ER-02 | SQLSTATE and driver failures map to internal codes and public statuses exactly as tabulated | §11.2 | S2-T-F03, S2-T-F04 and S2-T-F06; one injected fault per table row | E4 | G5 | test |
| S2-ER-03 | Recoverable domain rejections are receipted; invariant breaches abort without a receipt | §7.7, §11.2 | S2-T-C06 (receipted) and S2-T-F06 (no receipt) | E3, E4 | G5 | test |
| S2-ER-04 | Provider failures never leave a partial case and never return clinical output | §11.3 | S2-T-F05; inspect the response body and the case row | E4 | G5 | test |
| S2-ER-05 | A post-COMMIT failure is uncertain and is never auto-retried | §11.4 | S2-T-F02 and S2-T-D03 | E4 | G5 | test |
| S2-ER-06 | Caller retry reuses the same identity and retries only `503`, at most three attempts in all and only from G5 (DEC-08) | §11.5 | S2-T-F02 and an ingress assertion that a retried request reuses the exact body and `update_id`, that a fourth attempt never happens, and that `400`, `401` and `404` are never resent | E4, E1 | G4, G5 | test |
| S2-ER-07 | Logs and alerts exclude patient data, credentials, SQL and driver text | §11.6 | S2-T-H02 on captured output from every failure test | E6 | G5 | test |
| S2-ER-08 | Startup fails closed; shutdown cancels and rolls back | §11.7 | S2-T-F07 and S2-T-F08 | E4 | G5 | test |

## 13. Matrix I — deadline and operational behaviour (`S2-OPS`)

| ID | Requirement (compressed) | Design § | Verification | Env | Gate | Status |
|---|---|---|---|---|---|---|
| S2-OPS-01 | One 9 000 ms handler deadline inside 10 000 ms; inner budgets shorter; cancellation destroys the connection and aborts the transaction; a post-COMMIT abort is uncertain | §4.8 | S2-T-D01 to S2-T-D04 and S2-T-F02 | E1, E4 | G5 | test |
| S2-OPS-02 | Liveness is database-free; readiness is full; startup fails closed | §4.9 | S2-T-F07; `/health` answers with the database stopped, `/ready` does not | E4 | G5, G6 | test |
| S2-OPS-03 | No in-memory fallback exists in the production composition | §4.10 | S2-T-H01 static scan plus S2-T-F05; a database outage yields `service_unavailable`, never a memory write | E4, E6 | G5 | test |
| S2-OPS-04 | External provider calls occur outside database transactions | §4.7 | S2-T-F05 plus an instrumented assertion that no transaction is open during a provider call | E4 | G5 | test |
| S2-OPS-05 | Same-case events serialize on the case row; same-identity events serialize on the receipt key | §4.6 | S2-T-C01 and S2-T-C04 | E3 | G5 | test |

## 14. Matrix J — threat model (`S2-TM`)

| ID | Requirement (compressed) | Design § | Verification | Env | Gate | Status |
|---|---|---|---|---|---|---|
| S2-TM-01 | Signature, freshness, header/body equality and scheme version are checked before any database call | §12.4 T-01, T-22 | S2-T-N01, S2-T-N02, S2-T-N03; assert zero repository calls on each failure path | E1 | G4 | test |
| S2-TM-02 | A foreign, missing or purged case is indistinguishable in status, body and audit class from a case that never existed | §12.4 T-04, T-05 | S2-T-I04 and S2-T-C09; byte-compare the three responses and compare audit `change_kind`/`reason_code` | E2, E3 | G5 | test |
| S2-TM-03 | The runtime credential's ability to impersonate any actor through the GUC is recorded as a residual risk, not claimed as prevented | §12.4 T-10, §12.6 RR-1 | Review: RR-1 is present with severity and no contrary claim elsewhere | — | G1 | review |
| S2-TM-04 | Owner rewrite of audit is recorded as a platform trust boundary, not a prevented threat | §12.4 T-15, §12.6 RR-2 | Review: RR-2 present; §9.6 does not overclaim tamper evidence | — | G1 | review |
| S2-TM-05 | A per-actor live-case cap prevents unbounded row growth from one authenticated actor | §12.4 T-13, §7.3 | S2-T-I09 and S2-T-C10 | E2, E3 | G5 | test |
| S2-TM-06 | No log, error body or receipt carries text, clinical values, credentials, SQL or driver messages | §12.4 T-16 | S2-T-H02 and S2-T-A03 | E1, E6 | G5, G7 | test |
| S2-TM-07 | The closed-surface list is asserted by negative tests, not by inspection | §12.5, §13.5 | S2-T-P01 to S2-T-P07, S2-T-P10 and S2-T-P15 | E2, E5 | G6 | test |

## 15. Matrix K — testing obligations (`S2-TS`)

These rows are satisfied by the suite itself; they are `review` because they describe how other evidence is produced, not a runtime behaviour.

| ID | Requirement (compressed) | Design § | Verification | Env | Gate | Status |
|---|---|---|---|---|---|---|
| S2-TS-01 | All role, RLS, transaction, concurrency, pool and failure behaviour is tested against real PostgreSQL | §13.1 | Review the harness configuration; every E2/E3 row names a real instance | — | G3 | review |
| S2-TS-02 | No mocked database may satisfy a database-behaviour requirement | §13.1 | Review the test inventory for mock-backed rows; none permitted | — | G3 | review |
| S2-TS-03 | Every expected and every unexpected grant is asserted in both directions | §13.5 | S2-T-P08, S2-T-P09, S2-T-P14 and S2-T-P15 | E5 | G6 | review |
| S2-TS-04 | Every statement family is executed as the runtime role, not inferred from the ACL | §13.4 | S2-T-I03 and S2-T-I05 | E2 | G5 | review |
| S2-TS-05 | Duplicate delivery, expiry-during-wait, CAS races, message-ownership races, denial threshold and purge overlap each have a two-connection test | §13.6 | S2-T-C01, C03, C04, C06, C07, C08 | E3 | G3 | review |
| S2-TS-06 | Failure injection covers pre-COMMIT rollback, post-COMMIT uncertainty, timeout, permission denial and provider failure | §13.7 | S2-T-F01 to S2-T-F06 | E4 | G3 | review |
| S2-TS-07 | Retention tests backdate rows and assert exact counts, the cutoff guard, batch limits and the absence of a failure row | §13.8 | S2-T-R01 to S2-T-R05 | E2 | G3 | review |
| S2-TS-08 | The deadline and cancellation path is tested end to end, including no work after `COMMIT` | §13.9 | S2-T-D01 to S2-T-D04 | E4 | G3 | review |
| S2-TS-09 | Canonical payload and digest coverage are tested field by field | §13.10 | S2-T-N01 to S2-T-N04 | E1 | G3 | review |
| S2-TS-10 | Log, envelope and receipt hygiene is asserted by scanning captured output | §13.12 | S2-T-H02 and S2-T-H03 | E6 | G3 | review |
| S2-TS-11 | Every requirement is mapped to a test or explicitly marked design-only | §13.15 | This document: 116 rows, no unmapped requirement | — | G1 | review |

## 16. Matrix L — implementation gates (`S2-GT`)

| ID | Requirement (compressed) | Design § | Verification | Env | Gate | Status |
|---|---|---|---|---|---|---|
| S2-GT-01 | Eight sequential gates, each with entry, deliverables, exit evidence, rollback and approver; none may be merged | §14.1, §14.3 | Review the gate record; each gate has a signed exit artifact | — | G1 | review |
| S2-GT-02 | G1 freezes the design and resolves every open decision before implementation | §14.3 | The frozen hash and the decision record exist | — | G1 | review |
| S2-GT-03 | G2 is the only schema change; it is forward-only and leaves the two existing migrations untouched | §14.3 | S2-T-I01 and a diff of `supabase/migrations/` | E2 | G2 | test |
| S2-GT-04 | G3 must demonstrate that each test family can fail, not only pass | §14.3 | A mutation run that fails at least one test per family | E2–E6 | G3 | test |
| S2-GT-05 | G4 is the only gate that touches n8n, and it requires separate authorization | §14.3 | Review the change scope of every other gate; confirm that the workflow G7 publishes is byte-identical to the one accepted at G4 | — | G4 | review |
| S2-GT-06 | G6 must show readiness false under the previous policy, proving the replacement is real | §14.3 | Probe false with the Stage 1 policy; true with the matrix | E5 | G6 | test |
| S2-GT-07 | G8 is not complete until a live acceptance run and an induced alert exist as artifacts | §14.3 | Acceptance run record plus an induced overdue alert | E4 | G8 | test |
| S2-GT-08 | No gate may perform a manual grant, disable RLS, or run a role outside its purpose | §14.4 | Review each gate's SQL log for `GRANT`, `REVOKE`, `ALTER ROLE` and `SET ROLE` | — | G8 | review |

## 17. Matrix M — operations (`S2-OP`)

| ID | Requirement (compressed) | Design § | Verification | Env | Gate | Status |
|---|---|---|---|---|---|---|
| S2-OP-01 | One 9 000 ms handler deadline, real cancellation, connection destruction and rollback; no work after `COMMIT` | §4.8, §13.9 | S2-T-D01 to S2-T-D04 | E4 | G5 | test |
| S2-OP-02 | Purge runs under the purge credential with the cutoff guard, and its counts and `performed_by` are recorded | §15.3 | S2-T-R01 and S2-T-R04 | E2 | G8 | test |
| S2-OP-03 | Purge is verified by the newest run row and a zero 31-day backlog | §15.3 | Execute the two verification queries after a purge; both must satisfy the stated expectation | E2 | G8 | test |
| S2-OP-04 | Every credential has a named holder, a blast radius and a rotation procedure | §15.4 | Review the credential inventory against the four rows in §15.4 | — | G8 | review |
| S2-OP-05 | A restore is followed by an immediate purge to the current cutoff before serving | §15.6 | Restore rehearsal: restore, purge, assert zero 31-day backlog before traffic | E4 | G8 | test |
| S2-OP-06 | Alerts cover readiness, drift, invariant breach, timeouts, purge age, backlog and audit failure | §15.7 | Induce each condition; assert the stated severity | E4 | G8 | test |
| S2-OP-07 | Schema changes are forward-only; grants ship with policies in the same migration | §15.9 | S2-T-I02 and a review of the migration file for grant/policy co-location | E2 | G2 | partial |
| S2-OP-08 | The prohibited operations are stated and are not exceptions to be granted verbally | §15.10 | Review: §15.10 present and referenced by §14.4 | — | G1 | review |

## 18. Matrix N — open decisions (`S2-OD`)

| ID | Requirement (compressed) | Design § | Verification | Env | Gate | Status |
|---|---|---|---|---|---|---|
| S2-OD-01 | Every open decision is listed with options, a recommendation, the gate it blocks and the consequence of deferral | §16.2 | Review the register: 13 decisions, each with the four fields | — | G1 | review |
| S2-OD-02 | OD-3 is decided as A (A-plain); the record states the rationale, the blast radius and B1's incompatibility; no silent default selected it | §16.2, §16.3 | Review the decision record and its supersession table | — | G1 | review |
| S2-OD-03 | Approved decisions are logged with the revision that made them | §16.4 | Review the decision log: 25 entries with revisions, including DEC-03, 04, 07, 08 and 09 | — | G1 | review |
| S2-OD-04 | A provisional value is labelled provisional and is never presented as settled | §16.1 | Review §16.1 and the OD-1 and OD-4 rows: each value cites its acceptance under DEC-09 | — | G1 | review |

## 19. Property matrix (design §1.1)

Each property is a design-level promise; the table names the requirements that compose it. A property is accepted only when every constituent row is accepted.

| Property | Statement (abbreviated) | Composed of | Status |
|---|---|---|---|
| P-1 | A committed change survives restart with the same revision and state | S2-DB-02, S2-TX-03, S2-ID-04 | test |
| P-2 | One actor cannot read or mutate another's case, even with a forged id and a valid token | S2-SEC-01, S2-SEC-04, S2-ID-06, S2-TM-02 | test |
| P-3 | At most one pending confirmation, applied at most once | S2-CF-01, S2-CF-05, S2-TX-04 | test |
| P-4 | Duplicate, replay or retry never applies a second mutation; a committed event returns its outcome | S2-ID-03, S2-ID-04, S2-ID-08, S2-CF-06 | test |
| P-5 | Identity is `update_id`; the assertion covers identity and every operation-defining field | S2-ID-01, S2-ID-02, S2-ID-12 | test |
| P-6 | Expiry is `clock_timestamp()` after the lock, re-checked in the predicate; `now()` never authorises | S2-ID-13, S2-RT-02, S2-TX-04 | test |
| P-7 | Repository mutations and applicable rejections are audited atomically; pre-database and unavailable events are outside | S2-AU-01, S2-AU-02, S2-AU-03 | test + review |
| P-8 | Readiness verifies the exact matrix and fails on missing and unexpected grants | S2-SEC-02, S2-SEC-10, S2-TS-03 | test |
| P-9 | PostgreSQL unavailable means fail closed; no memory fallback | S2-OPS-02, S2-OPS-03, S2-ER-05 | test |
| P-10 | Receipts store only operational status, case id, revision, kind and timestamps | S2-ID-10, S2-AU-05 | test |
| P-11 | Repeated denial is bounded by a durable per-actor limit with no existence signal | S2-ID-14, S2-TM-02, S2-RT-07 | test |

## 20. Gap closure (design §3)

Every gap from the current-state analysis must be closed by a requirement, or explicitly carried.

| Gap | Description | Closed by | Residual |
|---|---|---|---|
| G-01 | No schema or repository | S2-DB-01, S2-TX-01, S2-GT-03 | None |
| G-02 | State split across four containers | S2-DB-02, S2-DB-07, S2-DB-08 | One authority in `cases` |
| G-03 | No durable message log or ownership record | S2-DB-03, S2-TX-05 | None |
| G-04 | Plaintext tokens, no consumed record | S2-CF-04, S2-CF-05, S2-CF-09 | OD-3 decided as A: no credential exists |
| G-05 | Concurrency control is object identity in one process | S2-TX-02, S2-TX-04, S2-TX-06 | None |
| G-06 | No ownership or RLS; runtime forbidden all privileges | S2-SEC-01 to S2-SEC-04, S2-SEC-10 | RR-1 remains |
| G-07 | Process-local replay consumed before execution | S2-ID-03, S2-ID-04, S2-ID-08 | None |
| G-08 | Application-clock expiry, delete on access | S2-ID-13, S2-RT-02 | None |
| G-09 | Collapsed failure taxonomy | S2-ER-02 | None |
| G-10 | No case audit | S2-AU-01 to S2-AU-06 | RR-2 remains |
| G-11 | No restart recovery or extraction snapshot | S2-DB-02, S2-DB-08, S2-TX-03 | Snapshot is not a clinical record |
| G-12 | No retention or purge | S2-RT-03 to S2-RT-06, S2-OP-02 | Failed run unrecorded (§10.5) |
| G-13 | `rejectMessage`/`close` unreachable | S2-CF-08 | Closed for a pending change by `cancel` (DEC-07); `close` stays unreachable |
| G-14 | Actor scope disagrees between modules | S2-SEC-04, S2-SEC-05, S2-DB-02 | None |
| G-15 | Readiness per event, all-or-nothing | S2-SEC-02, S2-OPS-02 | None |
| G-16 | Tokens transit n8n and chat text | S2-CF-03, S2-CF-09, S2-OD-02 | Closed by OD-3 = A: nothing secret is transmitted |
| G-17 | Identity is `message_id`; payload excludes kind and callback data | S2-ID-01, S2-ID-02, S2-ID-12 | None |

## 21. Coverage and counts

| Metric | Value |
|---|---|
| Requirement rows in this matrix | 116 |
| `test` | 86 |
| `review` | 28 |
| `partial` | 2 (S2-SEC-08, S2-OP-07) |
| `blocked` | 0 |
| Requirements with no row | 0 |
| Tests referenced | 86 distinct `S2-T-*` IDs across 11 families |
| Properties covered | 11 of 11 |
| Gaps mapped | 17 of 17 |

`partial` rows are counted once each and are accepted only when both halves are recorded. The arithmetic is 116 = 86 test + 28 review + 2 partial + 0 blocked. Revision 3 moved S2-CF-08 from `review` to `test`, because the cancel command now exists to be tested. Re-issuing the three OD-3 rows in revision 2 moved one to `test` (S2-CF-07) and two to `review` (S2-CF-03, S2-OD-02); no row changed its evidence standard.

The `review` count is high because three whole matrices — testing obligations (11 rows), implementation gates (8) and open decisions (4) — describe how evidence is produced rather than runtime behaviour. Those 23 meta rows account for 19 `review` and 4 `test`. The 93 functional rows are therefore 82 `test`, 9 `review` (S2-DB-07, S2-CF-03, S2-CF-09, S2-AU-03, S2-AU-07, S2-TM-03, S2-TM-04, S2-OP-04, S2-OP-08), 2 `partial` and 0 `blocked`.

## 22. Acceptance procedure and sign-off

A row is accepted when:

1. the named test or review has an artifact with a date and an environment;
2. the artifact was produced from the frozen design hash, not an earlier revision;
3. for `E2`–`E5` rows, the artifact names the PostgreSQL version and the role used;
4. the operator records the acceptance below.

| Field | Value |
|---|---|
| Design revision accepted | |
| Design hash accepted | |
| Matrix revision accepted | |
| OD-3 decision | A (A-plain), 2026-11-10, Omar Mohammed — recorded; G1 status is in the freeze record |
| Rows accepted | |
| Rows rejected or deferred | |
| Operator | |
| Date | |
| Implementation authorized | **No** — this matrix authorizes nothing |

An accepted row is accepted **for the design**, not for a deployment. Stage 2 implementation remains unauthorized until G1 closes.

## 23. Open decisions and their matrix impact

| OD | Decision | Blocks | Rows affected |
|---|---|---|---|
| OD-3 | Confirmation-credential exposure — **decided: A (A-plain)**, 2026-11-10, Omar Mohammed | Closed; no remaining gate | S2-CF-02, S2-CF-03, S2-CF-04, S2-CF-07, S2-OD-02 re-issued in revision 2 |
| OD-1 | Denial-limit parameters — accepted as written, DEC-09 | G5 tuning | S2-ID-14 (value only) |
| OD-4 | Live-case cap value — accepted: 20, DEC-09 | G5 only; it no longer blocks G8 | S2-TX-09, S2-TM-05 (value only) |
| OD-6 | Purge scheduler — accepted: external, DEC-09 | G8, which waits for it to be in place | S2-RT-06, S2-OP-02 |
| OD-2, OD-5, OD-7, OD-8, OD-9, OD-10, OD-11, OD-12, OD-13 | See design §16.2 | Named gate in §16.2 | No additional rows; each is recorded rather than tested |

## 24. Matrix revision

**Revision 1 — 2026-11-10.** First issue, derived from design revision 6. 116 requirement rows, 11 properties, 17 gaps, 13 open decisions. No test has been run and no row is accepted. OD-3 is unresolved, so the three confirmation rows that depend on it are `blocked` rather than provisionally satisfied.

**Revision 2 — 2026-11-10.** Delta review after OD-3 was decided as Option A (A-plain) by Omar Mohammed on 2026-11-10 (`docs/designs/phase-1.5-stage2-od3-decision.md`), against design revision 7. Re-issued `S2-CF-02` (no credential predicate), `S2-CF-03` (`blocked` → `review`), `S2-CF-04` (credential rules hold vacuously and are retained), `S2-CF-07` (`blocked` → `test`), `S2-CF-09` (HMAC rotation only) and `S2-OD-02` (`blocked` → `review`). Gap residuals G-04 and G-16 now record closure. Counts moved from 84/27/2/3 to 85/29/2/0; the row set is unchanged at 116, and no evidence standard was relaxed. The revision-1 bytes remain at `egm_stage2_design/frozen-rev6/matrix-r1.md`.

**Revision 3 — 2026-12-29.** Delta review against design revision 8. Re-issued `S2-CF-08` (`review` → `test`; the cancel command). Extended the evidence of `S2-DB-01`, `S2-CF-01`, `S2-CF-04`, `S2-CF-06`, `S2-SEC-02`, `S2-SEC-03`, `S2-SEC-10`, `S2-RT-01`, `S2-ER-01`, `S2-ER-06`, `S2-TM-07`, `S2-TS-03`, `S2-GT-05`, `S2-OD-03` and `S2-OD-04`. Added test IDs `S2-T-C11`, `S2-T-C12`, `S2-T-A05`, `S2-T-P14` and `S2-T-P15`. Counts moved from 85/29/2/0 to 86/28/2/0; the row set is unchanged at 116, no ID was renumbered and no requirement was removed. The revision-2 file is preserved unchanged at `docs/designs/phase-1.5-stage2-acceptance-matrix.md`.

**Revision 4 — 2026-12-29.** Delta review against design revision 9. Re-issued `S2-TX-09`: the refused 21st case has no receipt. Counts are unchanged at 86/28/2/0, as are the 116 rows and all test IDs. The revision-3 file is preserved unchanged at `docs/designs/phase-1.5-stage2-acceptance-matrix-rev3.md`.

*End of matrix.*
