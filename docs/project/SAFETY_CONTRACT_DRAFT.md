# CLINOVA safety contract

**DRAFT — NOT APPROVED — REQUIRES OPERATOR REVIEW**

**Draft 2, 2026-12-29**, after operator review. Written against commit `e73cceb` on `arena/c724e3ea-clinova`. The Phase 0 baseline was `1980817`; the [report](PHASE1_COMPLETION_REPORT.md#repository-baseline) reconciles the two. Changes are listed in the [correction register](PHASE1_CORRECTION_REGISTER.md). This document authorizes no code, migration, grant, workflow change, deployment or gate.

**Contents:** [How to read this](#how-to-read-this) · [A Scope](#a-purpose-and-scope) · [B Trust boundaries](#b-architecture-and-trust-boundaries) · [C Authentication](#c-identity-and-authentication) · [D Authorization](#d-authorization-and-roles) · [E Clinical limits](#e-clinical-safety-boundaries) · [F Case lifecycle](#f-case-lifecycle) · [G Data integrity](#g-data-integrity-and-persistence) · [H Audit and retention](#h-audit-and-retention) · [I Telegram responses](#i-telegram-responses) · [J Failures](#j-failure-handling) · [K Secrets and privacy](#k-secrets-privacy-and-logging) · [L Operations](#l-operations-and-deployment) · [Requirements](#requirements) · [Decisions](#decision-register) · [Design corrections](#corrections-needed-in-the-frozen-design) · [Evidence index](#evidence-index)

## How to read this

**Precedence.** If sources disagree:

1. Written operator decisions, newest first.
2. The frozen Stage 2 pair: [design revision 7](../designs/phase-1.5-stage2-persistent-case-storage.md) and [matrix revision 2](../designs/phase-1.5-stage2-acceptance-matrix.md). Only a new signed revision changes them.
3. The accepted [Stage 1 design](../designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md) and [verification record](../phase1.5-stage1-verification.md).
4. This contract, once approved.
5. Other documents. The [master plan](../CLINOVA_Master_Rebuild_Plan.md) is a roadmap and cannot override items 1 to 3.

This contract summarizes the frozen design and does not replace it. Where the two differ, the frozen design is right and this document has a defect.

**Kinds of statement.** *Today* means implemented behavior. *Stage 2* means approved but not built. *DEC-nn* means the operator has not decided. *DCR-nn* is a correction the frozen design needs. *LIM-nn* is a safety limitation that remains.

**Evidence codes**

| Code | Meaning |
|---|---|
| T | Automated offline test in this repository. The suite was run again during this revision: 190 passed, 0 failed, 0 skipped |
| P | One-off probe run by the assistant on 2026-12-29, in memory, outside the repository. It is direct evidence for that day only; nothing repeats it |
| L | Run by the assistant earlier on 2026-12-29 against a disposable PostgreSQL 18.6, since deleted. Not repeated in Phase 1 |
| O | Run or reported by the operator in November 2026. Not independently observed, except where the Stage 1 record says so |
| I | Read in the source or configuration while drafting. Shows what is written, not that it works |

File and line references for tests and design requirements are in the [evidence index](#evidence-index). Offline database tests use PGlite or fakes. They show SQL logic, not real PostgreSQL permission enforcement.

## A. Purpose and scope

CLINOVA is a **synthetic-data research prototype**. It lets allowlisted Telegram users build a case from explicit commands, checks that the information is complete and unambiguous, and returns a restricted status. Clinical reference tables, in the same local PostgreSQL database the API connects to, hold draft records that a pharmacist can review and confirm. The API has no access to those tables.

| In scope now | Not authorized |
|---|---|
| Synthetic cases through signed Telegram commands | Real patient data anywhere, including tests, logs and screenshots |
| Medication name lookup and candidate label search | Diagnosis, treatment, dosing, preparation or interaction advice |
| Renal estimates for testing, withheld from Telegram | Claims of clinical validity or production readiness |
| Draft clinical records with pharmacist confirmation | AI-written text sent to Telegram |
| Local PostgreSQL development | Production deployment, or any path around the safety API or renderer |

## B. Architecture and trust boundaries

```text
 UNTRUSTED                 TRUSTED TO SIGN             AUTHORITATIVE
┌──────────┐ update ┌───────────────────────┐ Bearer ┌──────────────────────┐
│ Telegram │───────▶│ n8n                   │ + HMAC │ CLINOVA safety API   │
│ user     │        │ decode, check, sign   │───────▶│ verify, authorize,   │
└──────────┘        │                       │        │ validate, decide     │
      ▲             │ restricted renderer ◀─┼────────│ closed status only   │
      │             └──────────┬────────────┘        └───┬──────────────┬───┘
      └────── fixed text ──────┘                 private │              │ names
                                              connection ▼              ▼ only
                                              ┌────────────┐   ┌─────────────────┐
  Pharmacist or administrator ── own login ──▶│ PostgreSQL │   │ RxNorm, OpenFDA,│
                                              └────────────┘   │ DailyMed        │
                                                               │ (untrusted)     │
                                                               └─────────────────┘
```

| Component | Responsible for | Must never |
|---|---|---|
| Telegram | Carrying messages. Its user ID is the actor's identity | Be treated as proof of who holds the account |
| n8n | Decoding, private-chat and allowlist filtering, signing, rendering, sending | Decide authorization or safety, hold a database password, or add clinical logic |
| Signed assertion | Proving which actor, message, time and text the workflow vouches for | Be described as a Telegram signature |
| Safety API | Authentication, authorization, validation, safety decisions, closed responses | Return free text, provider text or a recommendation |
| PostgreSQL | Identity of database logins, permissions, and in Stage 2 case ownership, concurrency, expiry and audit | Enforce clinical meaning |
| Restricted renderer | Turning a known status into fixed text | Pass through text or clinical values from the service |
| External sources | Candidate reference data | Be treated as verified, or as proof that something does not exist |
| AI providers | Nothing: none is connected | Influence authorization, or have output shown to users |

**Untrusted input:** message text, every request field before verification, external source responses, AI output, and any value a database client can set.

**One PostgreSQL database.** The approved local setup is one PostgreSQL server with one database, `clinova_dev`, serving both the safety API and the clinical tables ([decision](../decisions/2026-12-29-local-postgresql.md), [design line 4](../superpowers/specs/2026-12-29-local-postgresql-design.md)). A schema is a named group of tables inside that database, not another database.

| Schema in `clinova_dev` | Holds | Who uses it | Status |
|---|---|---|---|
| `public` | Clinical tables: roles, drugs, interactions, feedback, queries, sources, confirmations and audit. Also five earlier evidence tables | Pharmacist and administrator logins | Built by `db/local/setup.sql`. No report yet that it has been run on the operator's server |
| `auth` | `users`, which links each login to a person, and the recorded access-rule baseline | Identity checks | Built by `db/local/setup.sql:40-42,454` |
| `extensions` | Nothing; created empty by the original migration | No one | Built by `db/local/setup.sql:126` |
| `case_store` | The six Stage 2 case tables | The safety API, through `clinova_runtime` | **Does not exist yet** |

Today the API connects to this database only to check readiness; it reads and writes no table, and cases are in memory. The frozen design defines `case_store` as a schema, not a database (design line 368).

**Accepted limits** (frozen design §4.11 and §12.6). These are not solved by any control in this contract:

- **RR-1:** anyone holding the safety API's database password could read any actor's Stage 2 case.
- **RR-2:** the database owner can rewrite audit history.
- **RR-3:** anyone holding the signing key, or able to use it in n8n, can impersonate any actor.
- **RR-8:** someone who takes over a Telegram account is that user.
- The rest (purge misuse, response timing, restored backups) are in design §12.6.

## C. Identity and authentication

**Today (Stage 1, version 1).** Each case request needs a Bearer token and five `X-Clinova-Actor-*` headers: user, chat, message, timestamp and signature. The signature is HMAC-SHA256 over `clinova-actor-v1`, user, chat, message, timestamp and exact text, joined by line feeds. The backend checks, in this order: header form, private chat, time window (60 seconds by default, 5 to 300 allowed), header and body match, signature, then replay.

**Stage 2 (version 2, gate G4).** The same HMAC mechanism covers eight headers, adding update ID, update kind and callback data. The assertion no longer consumes a replay entry; durable receipts take over. Version 1 is then rejected.

Any failure is refused before case or database work, with no detailed reason. There is no unsigned fallback. The exact request format, limits, timeouts and error codes are in the [Stage 1 runbook](../phase1.5-stage1-runbook.md#3-assertion-and-http-contract).

## D. Authorization and roles

There are **two separate identity systems, with no link between them**:

- **Telegram actors** use the safety API. The backend knows only whether an ID is on its allowlist. It does not know about any role.
- **Database people** use their own PostgreSQL login and hold `pharmacist` and/or `administrator`.

### Where the Telegram allowlist is checked

There are two separate lists, configured separately:

| Step | Where | What it does |
|---|---|---|
| 1. n8n filter | `n8n/build/s01_route_incoming.js:53-60,106`, then the gate at `n8n/build/generator.mjs:16` | Refuses to sign for an ID outside `PHARMACIST_TELEGRAM_IDS` and `CLINOVA_QUERY_TELEGRAM_IDS`. Convenience only, not the security boundary |
| 2. API configuration | `src/api/runtime.js:32-34,81` | Loads `CLINOVA_SAFETY_ALLOWED_USER_IDS`; the API will not start if it is empty or malformed |
| 3. API check | `src/api/workflow-service.js:56` | Refuses an unlisted actor after the signature is verified, and before the readiness check or any case work |
| 4. API reply | `src/api/workflow-service.js:142-149`, `src/api/server.js:89` | Returns 400 `invalid_input` |

**Does the backend check independently?** The code does, using its own list. A probe on 2026-12-29 sent correctly signed requests over HTTP with the real verifier and service:

| Case | Result |
|---|---|
| Actor 333, correctly signed, **not listed** | 400 `invalid_input`; reached the service; no readiness check; no case |
| Same actor and request, **listed** (control) | 200 `case_created` |
| Actor 333, wrong signing key | 401; never reached the service |
| A listed actor with an added `is_pharmacist: true` field | 400 `invalid_input` |

**No test in the repository covers the first case**, so a later change could remove the check unnoticed. This contract therefore does not claim it as verified enforcement ([AUTH-06](#authentication-and-authorization)).

**Is n8n's role label trusted?** No. The decoder creates `is_pharmacist` and `access_level`, but no other node in the approved workflow reads them, and the request carries only chat ID, user ID, message ID and text (`n8n/clinova-workflow.json:145`). The API refuses extra fields (`src/api/workflow-service.js:17,19,54`).

### Permission matrix

A clinical role therefore gives no Telegram access, and being allowlisted proves no professional role ([DEC-05](#decision-register)).

| Action | Allowlisted Telegram actor | Pharmacist login | Administrator login | API login `clinova_runtime` | Owner or `postgres` |
|---|---|---|---|---|---|
| Create or change a case | Own cases | No | No | Today: no table access. Stage 2: for the current actor only | Bypasses the rules |
| Read a case | Own cases | No | No | Same as above | Bypasses the rules |
| Read clinical drug records | No | Yes | No | No | Bypasses the rules |
| Create or edit a draft | No | Yes | No | No | Bypasses the rules |
| Confirm someone else's draft | No | Yes | No | No | See note 1 |
| Confirm **own** draft | No | **Yes today, DEC-02** | No | No | See note 1 |
| Change a confirmed record | No | No | No | No | Can disable the control |
| Read clinical queries | No | Own only | No | No | Bypasses the rules |
| Grant or remove roles | No | No | Yes | No | Yes |
| Grant **self** the pharmacist role | No | No | **Yes today, DEC-01** | No | Yes |
| Read the clinical audit log | No | No | Yes | No | Yes |
| Read Stage 2 case audit | No | No | No | No, insert only | Yes |
| Purge expired cases (Stage 2) | No | No | No | No | Yes. The separate purge role normally does this |

Note 1: confirmation needs a person with the pharmacist role, so the `postgres` login is refused by the function. It could still disable the control itself.

A person can hold both database roles. The table shows each role alone.

### Clinical approval: two separate questions

| Question | Answer today |
|---|---|
| **Is the person technically a pharmacist?** | Enforced. `confirm_clinical_record` refuses anyone without the role and needs explicit confirmation, an unchanged draft and a source (`supabase/migrations/20261031000200_clinical_database.sql:252-268`). This proves a role in the database, not a professional licence |
| **Is the reviewer independent of the author?** | **Not enforced.** The function never compares the approver with the author, and the drug and interaction tables have no author column. `docs/database.md:56` says so. Feedback review has the same gap (lines 270-280) |

An approval today means only "a login with the pharmacist role confirmed this exact draft". It must not be described as an independent or second-person review. Whether to require one is [DEC-02](#decision-register). Whether an administrator may become the approver is [DEC-01](#decision-register). Both are undecided.

## E. Clinical safety boundaries

| Category | State | Allowed use |
|---|---|---|
| Information retrieval: RxNorm, OpenFDA, DailyMed | Works; tested with mocks. Results are candidates and never auto-selected | Synthetic testing |
| Data extraction: explicit `field=value` parsing | Works. No inference and no silent unit conversion | Synthetic testing |
| Data extraction: AI adapter | Code exists, connected to nothing | None |
| Calculations: renal estimates | Work. **Not clinically validated.** Telegram withholds the numbers; the API returns them to its authenticated caller | Synthetic testing |
| Interaction checking | Logic only, no data source. No record never means "no interaction" | None |
| Clinical recommendations | Disabled. The dose gate always refuses | Not authorized |
| Diagnosis and treatment decisions | Do not exist | Not authorized |

A database record marked `verified` shows that a pharmacist confirmed that exact draft. It does not show that the content is correct or applicable. Passing software tests never establishes clinical validity.

This contract adds no clinical rule. Enabling any row marked "None" or "Not authorized" needs a separate operator decision and clinical, privacy and security review.

## F. Case lifecycle

**Commands:** `/case_new`, then `/case <id>` with `set`, `medications_reset`, `reconcile`, `resolve`, `confirm`, `check`, `assess` or `renal`. The exact grammar is in the [integration document](../phase1-integration.md#synthetic-case-commands).

**States** (frozen design §8.1). No others exist.

| State | Allowed next step | Not allowed |
|---|---|---|
| Idle | Stage one change | Confirm |
| Staged | Confirm it; or the case expires | Stage another change; cancel |
| Applied | Stage again at the new revision | Confirm the same change again |
| Expired | Purge | Anything else, including confirming |
| Purged | None | None |

- Only the owning actor can use a case. A missing case and someone else's case look the same.
- Confirming raises the revision by one. A stale revision is refused.
- Confirming anything except a reconciliation clears reconciliation, and most changes clear earlier conflict choices (design §5.10).
- A case lasts 30 minutes by default, 24 hours at most, and is never extended.

### Confirmation: today and Stage 2

| | Today | Stage 2 (OD-3 Option A) |
|---|---|---|
| Command | `confirm <token> <revision>` | `confirm <revision> <kind>` |
| Secret | Plaintext token in memory, in the API response and in the Telegram message | None exists |
| Bound to | Owner, case, token and revision | Owner, case, revision, kind and the stored change |
| After a restart | Everything is lost | Case and pending change survive |

**Moving between them.** Today's cases exist only in memory and expire within 24 hours, so there is nothing to migrate. The database column, staging statement and API validator must change together (freeze record, H1 to H3). The renderer and command grammar must match them, because today's renderer rejects a confirmation without a token. No mixed version may run.

**The lost-token problem splits in two:**

- *The token was lost.* This **becomes obsolete** in Stage 2: there is no token, and the user already knows the revision and what they staged.
- *A staged change blocks the case and cannot be cancelled.* This **remains**. A mistaken change can only be confirmed or left to expire ([DEC-07](#decision-register)).

Two related facts are easy to miss:

- **LIM-01, accepted for synthetic testing only if you approve this contract:** the confirmation message names the case, revision and *type* of change, but not its *value*, today and in Stage 2. Choosing between conflicting values is also done by position, without showing them. A mistyped value can therefore be confirmed unnoticed. This follows the frozen design; [DEC-06](#decision-register) asks whether it is acceptable beyond synthetic testing.
- Stage 2 recovers a lost response when the **same** update is sent again. A user who retypes the command creates a new update, which is refused while a change is pending. Nothing in the current workflow resends the same update ([DEC-08](#decision-register)).

## G. Data integrity and persistence

| Topic | Today | Stage 2 must add |
|---|---|---|
| Actor attribution | Verified per request; not stored | Stored on every case, message, receipt and audit row |
| Ownership | Checked in application memory | Enforced by row-level security and foreign keys |
| Message association | One case per message, in memory | Unique per actor, surviving restart |
| Event identity | User and message ID | Actor and Telegram update ID, with a digest of the signed content |
| Transactions | None for cases | Change, audit and receipt commit together or not at all |
| Duplicates | Refused while the entry is live, even if the first attempt failed | The recorded outcome is returned; nothing is applied twice |
| Replay | 10,000 entries in one process, lost on restart | Durable receipts shared by all instances |
| Concurrent changes | Revision check in one process | Row lock plus revision check in the database |
| Uncertain result | Reported as unavailable; the work may still have been applied | Reported as unavailable; the receipt tells the truth on retry |
| Restart | All cases lost | Cases, pending changes and receipts survive |

**The six Stage 2 tables.** All are in the `case_store` schema. None exists yet, and there is no seventh. Lines refer to the [frozen design](../designs/phase-1.5-stage2-persistent-case-storage.md).

| Table | Line | Purpose |
|---|---|---|
| `cases` | 378 | Case state and the one pending change |
| `case_messages` | 421 | Confirmed messages |
| `case_events` | 448 | **Durable receipts** |
| `case_audit` | 488 | Audit rows; the API can only add them |
| `denial_counters` | 523 | Limits repeated denials |
| `retention_runs` | 555 | Record of purge runs |

**Where receipts are stored.** One `case_events` row is the receipt; there is no separate receipt table.

- **Identity:** `actor_key` and `update_id`, the primary key (line 460), with `request_digest` to detect changed content (line 453).
- **Recorded outcome:** `outcome_status`, `outcome_payload`, `resulting_revision` and `completed_at` (lines 455-459). The payload may hold only status, case ID, revision and kind (lines 467-469).
- **No receipt** is written for `check`, `assess` or `renal` (line 479), or for a denial. `denial_counters` is not a receipt (line 546), and audit cannot act as one (line 624).

There is no in-memory fallback: if PostgreSQL is unavailable, case operations fail.

## H. Audit and retention

**Case audit (Stage 2).** Every decision made inside a transaction is audited in that same transaction: creation, staging, confirmation, rejection, expiry refusal, ownership denial up to the limit, digest conflicts, snapshots and purges. Each row records the actor, case, update, revisions, type, outcome and a fixed reason code. The API can add rows but not read or change them.

**Not covered:** requests refused before the database, and events while the database is down. No report may claim that every request is audited.

**Clinical audit (exists).** Changes to clinical and role tables are recorded with the person and login, and rows cannot be edited or deleted by ordinary logins. Drug and interaction changes include before-and-after content, so clinical notes must never contain patient identifiers.

**Case retention, approved in design §10.3**

| Data | Kept for |
|---|---|
| Cases, messages, receipts and their audit | 30 days after expiry |
| Audit of denials with no case | 31 days |
| Denial counters | 1 day |
| Audit of a purge | 1 year |
| Record of each successful purge run | Not deleted |

Purging is allowed only through one guarded function that refuses to shorten retention. A failed purge leaves no record, so failure is detected by a missing run. A restored backup must be purged before it is used.

**No retention period exists for clinical records, clinical audit, feedback or stored queries.** That is an operator decision ([DEC-10](#decision-register)).

**Never recorded in case audit or logs:** message text, patient values, renal or extraction output, provider text, SQL, driver errors, passwords, tokens, signatures or keys.

## I. Telegram responses

`Safety API → closed status → restricted renderer → Telegram` is the only allowed path. The renderer validates the response again, and anything unrecognized becomes "Service unavailable". Every reply ends with the safety-hold notice.

### Stage 1 contract: in force today

| Class | Statuses |
|---|---|
| Case progress | `case_created`, `change_confirmed`, `case_incomplete` |
| Confirmation | `confirmation_required`, which **must** carry `confirmation_token` |
| Clarification | `clarification_required`, `reconciliation_required` |
| Restricted status | `assessment_unavailable`, `renal_calculated` (numbers withheld), `renal_incomplete` |
| Error | `case_expired`, `invalid_input`, `service_unavailable` |

Replies may contain only fixed text, the case ID, the revision, the confirmation token, and the positions of unresolved medications. The API and the renderer both reject a confirmation without a token (`src/api/server.js:24`, `n8n/build/s43_restricted_status.js:10`).

### Stage 2 contract: approved, not built

The Stage 1 classes stay, with two changes: `rate_limited` is added with `retry_after` (1 to 60 seconds), and `confirmation_required` carries exactly `version`, `status`, `case_id`, `revision` and `kind` (OD-3 record, line 81).

**Stage 2 must not generate, transmit, store or accept a confirmation token.**

| Action | Rule | Source |
|---|---|---|
| Generate | No confirmation credential or secret is created | Design line 1208; S2-CF-04 |
| Transmit | No token in API responses, n8n or Telegram replies | OD-3 record, lines 71 and 81 |
| Store | No token or token-hash column. A receipt containing one breaks a constraint. `confirmation_fingerprint` stays empty | Design lines 414, 467 and 513 |
| Accept | The command takes a revision and kind, not a token. A response containing a token is rejected as invalid | OD-3 record, lines 71 and 75-76; S2-T-A04 |

These are requirements on Stage 2, not a description of today's system. The two contracts must not be mixed. No gate in the frozen design is assigned the renderer change, so without [DCR-07](#corrections-needed-in-the-frozen-design) today's renderer would answer every Stage 2 confirmation with "Service unavailable".

### Both stages

**Prohibited:** AI-written text, provider or label text, clinical values, dose or interaction statements, error details, and any send that skips the renderer.

## J. Failure handling

When a required check cannot be completed, the answer is refusal, never a guess or a partial success.

| Failure | Safe behavior | Verified? |
|---|---|---|
| Missing or wrong Bearer token | 401; nothing is processed | Yes, T |
| Missing, malformed, stale or wrong signature | 401; no case or database work | Yes, T. Not through n8n Cloud |
| Group chat, or user and chat differ | n8n does not sign; the API returns 400 | Yes, T |
| Actor not on the allowlist | n8n does not sign; the API returns 400 `invalid_input` | n8n side: T. API side: P and I only; no repository test |
| Someone else's or a missing case | `invalid_input`, the same for both | Yes, T, in memory. Database isolation is Stage 2 |
| Invalid command, body or size | 400 `invalid_input` | Yes, T |
| Replayed message | 401 while the entry is live; 503 when the store is full | Yes, T, one process only |
| Database unreachable or wrong password | API will not start; 503 if already running | Yes, T and O on 17.11. Not repeated on 18 |
| Database permissions differ from policy | API will not start; 503 if already running | Yes, T, L and O. Supabase-internal schemas are not inspected |
| Transaction fails before commit | Rolled back; nothing applied | T with fakes; L for a real error. Case transactions are Stage 2 |
| Commit result unknown | 503; never retried automatically | T with fakes. Recovery is Stage 2 |
| Concurrent change | The stale one is refused | T, one process. Across processes is Stage 2 |
| Handler timeout | 503; the work may finish in the background | T for the response. Real cancellation is Stage 2 |
| External source fails or returns bad data | `service_unavailable`; never "nothing found" | Yes, T with mocks |
| AI extraction fails or invents values | Rejected | T, but not connected |
| n8n signing fails | Workflow stops before calling the API | T for configuration. Not observed in Cloud |
| Telegram delivery fails | No false success; the case state is unaffected | Not verified. Success was operator-reported only |

## K. Secrets, privacy and logging

- **Independent secrets.** The Bearer token, signing key and database password are separate random values. Each person's database password is their own.
- **Where they live.** A password manager, protected environment or n8n credential. Never in source, SQL, Git, chat, screenshots, command arguments, workflow exports or n8n variables.
- **Environment files.** `.env.example` holds names and blanks only.
- **TLS.** Remote databases need full certificate and hostname verification. Unencrypted connections are allowed only to this computer. Test certificates are public and must never be deployed.
- **n8n execution data.** Success, error, manual and progress saving stay off, and pinned data stays empty. Today's confirmation token passes through n8n and Telegram, which is why Stage 2 removes it.
- **Logs.** Fixed event names and codes only. The safety API currently writes no request logs.
- **If a secret is exposed,** rotate it first. One runtime password was pasted into a chat in November and was rotated.
- **External sources.** `assess` sends medication names to RxNorm, OpenFDA and DailyMed, so those names must be synthetic.

**Synthetic data policy.** Test data must be invented and obviously artificial. Never use real, copied, shortened or "anonymized" patient records. No software check detects real data, so this depends on the people using the system. If real data is entered, stop, do not copy it into a report, and tell the operator.

## L. Operations and deployment

Deployment is **not authorized**. Before any future deployment decision, all of these need recorded evidence:

| Area | Must be shown | Now |
|---|---|---|
| Environment separation | Development, test and any cloud target are distinct and checked before use | This checkout is still linked to a Supabase cloud project |
| Database identity | The API uses only `clinova_runtime`, and people use their own logins | Shown on a disposable server only |
| Readiness | Startup refuses any permission difference | Works for Stage 1; Stage 2 needs the exact matrix (G6) |
| Network exposure | Only intended listeners are reachable; no leftover tunnel | PostgreSQL was seen listening on all interfaces |
| Backup and recovery | A restore rehearsal, including the purge | None |
| Monitoring | Alerts shown to fire | None |
| Migrations | Forward-only and approved by the operator | Two exist, unedited |
| Rollback | A tested way back for service and database | Defined per gate, not tested |
| Security review | Independent review with findings closed | None for a deployment |
| Clinical and privacy review | Completed by qualified people | None |

## Requirements

**Status:** *Implemented* needs evidence, not just a description. *Partially implemented* means a named part or proof is missing. *Planned* means approved but not built. *Unresolved* means an operator decision comes first.

Implemented never means deployed, production-ready or clinically valid. `S2-…` IDs refer to the acceptance matrix, which defines the detailed tests. In the last column, *G1* to *G8* are Stage 2 gates and *Phase* numbers come from the master plan.

### Safety

| ID | Requirement | Rationale | Authority | Status | Evidence | Acceptance criteria | Stage or gate |
|---|---|---|---|---|---|---|---|
| SAF-01 | Only synthetic data is used, everywhere | No privacy or clinical approval exists | Design §1.2; clinical-safety.md | Partially implemented | I: every reply warns the user. Nothing detects real data | Policy approved; all fixtures and demos reviewed as synthetic | All |
| SAF-02 | No diagnosis, treatment, dose, preparation or interaction advice is produced | Nothing is clinically validated | clinical-safety.md; design §1.2 | Implemented | T: safety.test.js, API-01, API-17, P1-15 | Tests pass; every reachable reply carries the hold notice | All |
| SAF-03 | No document or report claims clinical validity or production readiness | Such claims could cause unsafe use | Freeze record §2 | Partially implemented | I: documents read by the assistant in Phase 1. No independent review | Checked at each phase review | All |
| SAF-04 | One unresolved medication blocks all clinical lookups | Partial identity gives misleading results | phase1-clinical-safety.md | Implemented | T: P1-02, API-02 | Zero label or interaction calls when any name is unresolved | Stage 1 |
| SAF-05 | Medication and label candidates are never selected automatically | A near match can be the wrong drug | clinical-safety.md | Implemented | T: P1-01, P1-04, P1-07 | A single approximate match still needs clarification | Stage 1 |
| SAF-06 | Missing interaction evidence is never reported as "no interaction" | Absence of data is not safety | clinical-safety.md; architecture.md | Implemented | T: interaction-engine.test.js, P1-15 | Unavailable and no-record stay distinct and unknown | Stage 1 |
| SAF-07 | Renal estimates need explicit units, equation sex, weight method and confirmation, and are blocked for unsupported groups | Assumed inputs give wrong estimates | clinical-safety.md | Implemented | T: patient-renal.test.js, P1-11, P1-13, P1-14 | Every missing or unsupported input gives no estimate | Stage 1 |
| SAF-08 | Calculation, retrieval, extraction and interaction logic is clinically validated before any clinical use | Software tests do not show clinical correctness | clinical-safety.md | Planned | None | Signed review by qualified clinicians | Not scheduled |
| SAF-09 | AI output never affects authorization and never reaches users; no AI provider is connected | Model output is untrusted | phase1-integration.md | Partially implemented | T: P1-15 and API-08 cover replies only. I: no runtime file imports the adapter. No test guards that or the authorization part | A test fails if runtime code imports an AI adapter without a new decision | All |
| SAF-10 | Every case change is staged and then explicitly confirmed | Stops accidental or misread changes | phase1-integration.md; design §8 | Implemented | T: API-05, API-12, P1-17 | No change applies without a valid confirmation | Stage 1, G5 |
| SAF-11 | Before confirming, the user is shown the case, the revision and the type of change. The value is not shown (LIM-01) | Lets the user match the confirmation to the staged change without putting clinical values in a reply | Design §8.2; OD-3 record line 81 | Partially implemented | I: `n8n/build/s43_restricted_status.js:17-20`. No test checks this reply text | A test shows the reply contains case, revision and kind, and no value | Stage 1, G4, G7 |
| SAF-12 | An incomplete or changed medication list blocks assessment | Assessing a partial list is unsafe | phase1-integration.md | Implemented | T: P1-21, API-05 | Any later change requires reconciling again | Stage 1 |

### Authentication and authorization

| ID | Requirement | Rationale | Authority | Status | Evidence | Acceptance criteria | Stage or gate |
|---|---|---|---|---|---|---|---|
| AUTH-01 | Every case request needs a valid Bearer token and signed assertion; no unsigned path exists | A leaked token alone must not allow naming an actor | Stage 1 design | Implemented | T: API-S1-01. L: signed exchange | Unsigned requests never reach the service | Stage 1 |
| AUTH-02 | The version 1 signature covers actor, chat, message, time and exact text, and headers match the body | Stops altered requests | Stage 1 design | Implemented | T: ASSERT-01, ASSERT-03, ASSERT-04, API-S1-02 | Changing any one field is refused | Stage 1 |
| AUTH-03 | Assertions are fresh, and signatures are compared in constant time | Limits replay and guessing | Stage 1 design | Implemented | T: ASSERT-05. I: `src/security/actor-assertion.js:121,131` | Refused outside the window | Stage 1 |
| AUTH-04 | Version 2 covers update ID, kind and callback data in eight headers, and version 1 is refused | Stage 2 identity depends on them | S2-ID-02, S2-ID-12, S2-TM-01 | Planned | None | Matrix tests for those rows pass | G4 |
| AUTH-05 | Only private chats where user and chat IDs match are accepted | Group messages have no single owner | Stage 1 design | Implemented | T: ASSERT-04, API-19 | Group and mismatched input is never signed or processed | Stage 1 |
| AUTH-06 | The backend enforces its own allowlist, whatever n8n decides | n8n is not the security authority | Stage 1 design | Partially implemented | P: refused with 400, and accepted when listed. I: `src/api/workflow-service.js:56`. T: n8n side only. **No repository test of the API side** | A retained test sends a correctly signed, unlisted actor to the API and gets 400 with no case work, with a listed control | Phase 2 |
| AUTH-07 | What an allowlisted Telegram actor may claim to be is defined | The allowlist proves no professional role | Gap found in Phase 1 | Unresolved | I: the label is made in `n8n/build/s01_route_incoming.js:125-126` and never sent | Set by DEC-05 | Before any link to clinical records |
| AUTH-08 | Only the owner can use a case, and others learn nothing about it | Case isolation | S2-SEC-04, S2-TM-02 | Partially implemented | T: P1-16, API-06, in memory | Real-database isolation tests pass | G2, G5 |
| AUTH-09 | **C-01:** `/ready` needs the Bearer token before any database work and runs at most two checks, without queuing | Open probes could exhaust the database | Consolidated review C-01 | Implemented | T: API-S1-05, API-S1-06. I: `src/api/server.js:53-67` | Unauthorized or excess probes do no database work | Stage 1 |
| AUTH-10 | **C-02:** readiness checks effective privileges from direct grants, `PUBLIC` and memberships | One stray grant could widen access unnoticed | Consolidated review C-02; S2-SEC-02 | Partially implemented | T: PG-03, PG-04, LOCAL-04. L. O: 15/15. Supabase-internal schemas are skipped | Exact matrix, failing on missing and extra grants, with internal schemas checked | G6 |
| AUTH-11 | `clinova_runtime` has no special rights, no memberships and no table access in Stage 1 | Limits damage if its password leaks | Stage 1 design | Implemented | T: LOCAL-03. L: PG-LIVE on 18.6. O on 17.11 | The live test passes on the server in use (OPS-08) | Stage 1 |
| AUTH-12 | Each person has their own database login, and settings or role switches cannot change who they are | An approval must belong to a real person | Local PostgreSQL decision | Implemented | T: LOCAL-03, LOCAL-05. L: real password logins | The access check passes on the server in use (OPS-08) | Local database |
| AUTH-13 | Technical role check: only a login with the pharmacist role can confirm a clinical record, for the exact draft reviewed. This does not mean independent review (AUTH-15) | Stops unauthorized or stale approval | Clinical migration; database.md | Implemented | T: migrations.test.js. L: administrator and API refused | Wrong role or changed draft is refused | Clinical database |
| AUTH-14 | Whether administrators may give themselves the pharmacist role is decided and enforced | It bypasses the role separation | Operator decision needed | Unresolved | L: self-grant worked and is audited. I: `supabase/migrations/20261031000200_clinical_database.sql:296-299` | Set by DEC-01 | Before approvals are relied on |
| AUTH-15 | Independent review: whether the approver must be someone other than the author is decided and enforced | No independent check today | Operator decision needed | Unresolved | I: `docs/database.md:56`; the function at `supabase/migrations/20261031000200_clinical_database.sql:252-268` has no such check. T: the offline test itself creates and confirms a draft as the same pharmacist (`tests/database/migrations.test.js:43-46,91`) | Set by DEC-02 | Before approvals are relied on |
| AUTH-16 | Stage 2 owner, runtime and purge roles are separate | No single credential should do everything | S2-SEC-01, S2-SEC-07 | Planned | None | Matrix tests for those rows pass | G2, G6 |

### Data integrity and persistence

| ID | Requirement | Rationale | Authority | Status | Evidence | Acceptance criteria | Stage or gate |
|---|---|---|---|---|---|---|---|
| DATA-01 | PostgreSQL is the only store for cases, with no memory fallback | Two sources of truth can disagree | S2-OPS-03 | Planned | None: cases are in memory today | A database outage gives 503 and writes nothing | G5 |
| DATA-02 | Confirmed state and pending changes survive a restart | Restart must not lose or reset work | Design P-1 | Planned | None | Restart test returns the same revision and state | G5 |
| DATA-03 | A case has at most one pending change | Makes a confirmation unambiguous | S2-CF-01 | Partially implemented | T: P1-17, in memory | Database constraint and concurrency tests pass | G2, G5 |
| DATA-04 | A change applies only at the expected revision | Prevents lost updates | S2-TX-04 | Partially implemented | T: P1-17, API-16, one process | Two-connection tests pass | G5 |
| DATA-05 | Stage 2 confirmation binds owner, case, revision, kind and stored change, with no token | OD-3 Option A | OD-3 record; S2-CF-02, S2-CF-04 | Planned | None | Matrix tests pass; no token exists anywhere | G4, G5, G7 |
| DATA-06 | A change, its audit and its receipt commit together or not at all | Prevents half-recorded decisions | S2-TX-03, S2-AU-02 | Planned | None | Fault tests leave none of the three | G5 |
| DATA-07 | An event is identified by actor and update ID, with a digest of its content | Message IDs can collide | S2-ID-01, S2-ID-05 | Planned | None. Specified as `case_store.case_events`, design lines 448-470 | Same ID with different content is refused | G4, G5 |
| DATA-08 | A repeated event returns its recorded outcome and applies nothing | Retries must be safe | S2-ID-08, S2-CF-06 | Planned | None. The receipt is the `case_events` row, design lines 455-460 | Replay table tested row by row | G5 |
| DATA-09 | Until then, the replay guard refuses duplicates and never drops a live entry to make room | Interim protection | Stage 1 design | Implemented | T: ASSERT-06, ASSERT-07, API-S1-03 | Runs as a single process only | Stage 1 |
| DATA-10 | An uncertain commit is reported as unavailable and never retried automatically | Guessing could apply a change twice | S2-ID-08, S2-ER-05 | Partially implemented | T: PG-08 with a fake database | Post-commit fault test recovers through the receipt | G5 |
| DATA-11 | Case lifetime is fixed at creation, 30 minutes by default and 24 hours at most, using the database clock | Prevents long-lived or disputed cases | S2-RT-01, S2-ID-13 | Partially implemented | T: P1-18, API-06, application clock | Expiry-while-waiting test passes | G2, G5 |
| DATA-12 | A Telegram message belongs to one case only | Prevents reusing one patient's facts for another | S2-DB-03 | Partially implemented | T: P1-16, in memory | Uniqueness holds across restart and connections | G2 |
| DATA-13 | Stage 2 uses exactly six tables in `case_store`, with forced row-level security | Matches the approved design | Design §5, §6 | Planned | None | Matrix schema rows pass | G2 |
| DATA-14 | The actor setting exists only inside its transaction | One user's identity must not leak to the next | S2-SEC-05 | Implemented | T: PG-05. L: PG-LIVE | Cleared after commit, rollback and error on one connection | Stage 1 |
| DATA-15 | The way out of an unwanted pending change is decided | It blocks the case until expiry | CURRENT_STATE item 5 | Unresolved | I: no command reaches `rejectMessage` | Set by DEC-07 | G4 |
| DATA-16 | External calls happen outside database transactions | A slow source must not hold locks | S2-OPS-04 | Planned | None | No open transaction during a source call | G5 |
| DATA-17 | Changes clear reconciliation, conflict choices and product details as specified | Old answers must not apply to new facts | S2-DB-08 | Partially implemented | T: P1-20, API-05, API-18, in memory | Transition table tested on the database | G5 |
| DATA-18 | A confirmed clinical record cannot be changed; a correction is a new version | Preserves what was approved | Clinical migration | Implemented | T: migrations.test.js. No recorded run on real PostgreSQL | Edit and delete refused for ordinary logins | Clinical database |
| DATA-19 | Repeated denials and live cases per actor are limited | Bounds abuse and growth | S2-ID-14, S2-TX-09 | Planned | None. The values 10 per minute and 20 cases are provisional | Matrix tests pass with confirmed values | G5 |

### Audit and retention

| ID | Requirement | Rationale | Authority | Status | Evidence | Acceptance criteria | Stage or gate |
|---|---|---|---|---|---|---|---|
| AUD-01 | Every in-transaction case decision is audited with actor, case, revisions, type and outcome | Decisions must be traceable | S2-AU-02, S2-AU-04 | Planned | None | Matrix tests pass | G2, G5 |
| AUD-02 | The API can add case audit rows but not read, change or delete them | Protects the record from the service | S2-AU-01 | Planned | None | Permission tests refuse all three | G2, G6 |
| AUD-03 | Responses, logs and audit never hold secrets, message text, clinical values, SQL or driver errors | Logs spread and are kept | S2-ER-07, S2-AU-05 | Partially implemented | T: API-S1-07, RUNTIME-07 for errors | Output of every failure test is scanned | G5 |
| AUD-04 | Clinical and role changes are audited with the person and login, append-only for ordinary logins | Approvals must be attributable | Clinical migration | Implemented | T: migrations.test.js. L: approval recorded under the right person | Edits and deletes refused | Clinical database |
| AUD-05 | Case data follows the approved retention schedule | Data must not grow without limit | S2-RT-03, S2-AU-06 | Planned | None | Backdated-row tests pass | G2, G5 |
| AUD-06 | Purging uses one guarded function and leaves evidence, and a missed run raises an alert | Deletion must itself be provable | S2-RT-05, S2-RT-06 | Planned | None | Purge run with counts, and an induced alert | G2, G8 |
| AUD-07 | Clinical records, clinical audit, feedback and stored queries have a retention and deletion rule | None exists | database.md | Unresolved | I: no rule or procedure found | Set by DEC-10 | Before real data |
| AUD-08 | Audit claims state their limits: the owner can rewrite history, and pre-database events are not recorded | Prevents false assurance | S2-AU-03, S2-TM-04 | Partially implemented | I: the limits are written in design §9.2 and §12.6 and in sections B and H. No independent review | Checked at each review | All |

### Integration

| ID | Requirement | Rationale | Authority | Status | Evidence | Acceptance criteria | Stage or gate |
|---|---|---|---|---|---|---|---|
| INT-01 | n8n only transports, signs and renders; it holds no clinical logic or database password | The backend must stay authoritative | architecture.md; Stage 1 design | Implemented | T: API-09, n8n-cloud.test.js. O: clean export inspected | Exactly the seven approved nodes | Stage 1 |
| INT-02 | Every Telegram send passes through the restricted renderer | Prevents unsafe text reaching users | Stage 1 design | Implemented | T: API-09, P1-19, P1-25 | Graph test finds no other path | Stage 1 |
| INT-03 | Statuses and fields are a closed list, checked by both the API and the renderer | Blocks smuggled content | S2-ER-01 | Implemented | T: API-08, API-17 | Unknown status or field is refused | Stage 1, G7 |
| INT-04 | Replies contain no clinical values, source text or AI text | Values are unvalidated | phase1-integration.md | Implemented | T: API-04, API-08 | Renal numbers never appear in a reply | Stage 1 |
| INT-05 | Stage 2 never generates, transmits, stores or accepts a confirmation token | OD-3 Option A | OD-3 record lines 71-81; S2-CF-04 | Planned | None: the token is still sent today | S2-T-A04, S2-T-I10 and S2-T-H02 pass; API, renderer and command change together | G2, G4, G5, G7 |
| INT-06 | A signing failure stops the workflow, and case requests are not retried automatically | No unsigned or duplicate requests | Stage 1 design | Implemented | T: n8n-cloud.test.js. I: workflow settings | Settings unchanged in every export | Stage 1 |
| INT-07 | Whether n8n may resend the same update in Stage 2 is decided | Recovery from a lost response depends on it | Design §4.2, §11.5; S2-ER-06 | Unresolved | I: the cited decision is not in the register | Set by DEC-08 | G4 |
| INT-08 | Edits, callbacks, channels, voice and captions are never signed | Only original private text is supported | Stage 1 design | Implemented | T: API-19, n8n-cloud.test.js | Each kind is refused before HTTP | Stage 1 |
| INT-09 | External source failures are bounded and reported as unavailable | A failure is not a finding | S2-ER-04 | Implemented | T: API-07, API-15, P1-09, label-retrieval.test.js | Timeouts and bad data never become results | Stage 1 |
| INT-10 | Only synthetic medication names leave the system until a privacy review | Names are sent to outside services | architecture.md | Partially implemented | I: policy only; no technical control | Privacy review before any real name is sent | All |
| INT-11 | Repeated denials return `rate_limited` with a retry time | Gives a clear, bounded answer | S2-ER-01 | Planned | None | S2-T-A02 passes | G7 |
| INT-12 | The signed path works from Telegram through Cloud and back, including its failures | Offline tests do not run n8n | Stage 1 record | Partially implemented | O: success path only. No Cloud failure evidence | Recorded success and failure runs | Before G4 |

### Operations

| ID | Requirement | Rationale | Authority | Status | Evidence | Acceptance criteria | Stage or gate |
|---|---|---|---|---|---|---|---|
| OPS-01 | The API refuses to start unless readiness is exactly true | No unsafe partial mode | Stage 1 design; S2-ER-08 | Implemented | T: RUNTIME-02, RUNTIME-08. O: startup refusals | Each deviation stops startup | Stage 1, G6 |
| OPS-02 | `/health` never uses the database and states that recommendations are disabled | Liveness must not depend on data | S2-OPS-02 | Implemented | T: API-S1-05. I: `src/api/server.js:52` | Answers with the database stopped | Stage 1 |
| OPS-03 | Secrets are independent, come from protected configuration and never enter the repository | Limits exposure | Stage 1 runbook §2 | Partially implemented | T: ASSERT-08 and DB-CONFIG-03 cover configuration. The repository part rests on one pattern scan on 2026-12-29, which can miss unusual formats | Scan and review before every push | All |
| OPS-04 | Remote databases need full TLS verification; unencrypted is for this computer only | Stops interception | Stage 1 design | Implemented | T: DB-CONFIG-04, DB-CONFIG-05, postgres-tls.test.js | No insecure retry | Stage 1 |
| OPS-05 | Workflow exports hold credential references only, and executions are not saved | Signed requests must not be kept | Stage 1 runbook §5 | Implemented | T: n8n-cloud.test.js. O: clean export inspected 2026-11-08 | Recheck any newly published version | Stage 1 |
| OPS-06 | One 9-second deadline sits inside a 10-second response limit and really cancels work | A timed-out request must not keep changing data | S2-OPS-01 | Planned | None: today's 30-second handler limit exceeds the server's 10 | Deadline tests pass | G5 |
| OPS-07 | Only intended network listeners are reachable | Reduces attack surface | Local PostgreSQL guide | Partially implemented | I: API defaults to this computer. PostgreSQL was seen on all interfaces | Operator records the listeners and closes extras | Phase 4 |
| OPS-08 | The local setup passes its access check and live test on the operator's own server | A disposable server is not the real one | Local PostgreSQL decision | Partially implemented | L: both pass on the disposable 18.6 | Operator reports both passing | Phase 4 |
| OPS-09 | Backups exist, a restore is rehearsed, and restored cases are purged before use | Restores can lose data or revive deleted data | S2-OP-05 | Planned | None | Recorded rehearsal | G8 |
| OPS-10 | Alerts cover readiness, permission drift, broken invariants, timeouts, purge age and audit failure | Silent failure is unsafe | S2-OP-06 | Planned | None | Each alert shown to fire | G8 |
| OPS-11 | Migrations are forward-only and operator-approved, and applied ones are never edited | Keeps databases reproducible | S2-OP-07, S2-GT-03 | Partially implemented | I: `git diff 1980817 e73cceb -- supabase` is empty. No control enforces approval, and no upgrade of an existing database has been tested | Diff checked at each gate | All |
| OPS-12 | The target is confirmed before any database or Supabase command | Prevents changing the wrong system | CURRENT_STATE item 6 | Partially implemented | T: LOCAL-02, setup refuses other databases. The cloud link remains | Target recorded before each operation | All |
| OPS-13 | Every credential has a named holder and a rotation procedure | Speeds up incident response | S2-OP-04 | Planned | I: a Stage 1 rotation procedure exists; no inventory of holders | Inventory reviewed | G8 |
| OPS-14 | Security, clinical and privacy reviews are complete before any deployment with real users | None has been done for that purpose | clinical-safety.md; architecture.md | Planned | None | Signed reviews | Before deployment |
| OPS-15 | A signed Stage 2 revision names the database used for testing before G2 starts | The frozen design names a different one | Local PostgreSQL decision; freeze record §7 | Unresolved | I: design §1.3, §13.2 | Set by DEC-03. Separate from OPS-18 | Before G2 |
| OPS-16 | Every other open Stage 2 decision has a signed resolution or an accepted deferral | The design's own G1 evidence asks for it | Design §14.3; S2-GT-02 | Unresolved | I: no signed list found | Set by DEC-09 | Before G2 |
| OPS-17 | The `postgres` login is used only for setup and maintenance | It bypasses every rule | Local PostgreSQL decision | Partially implemented | I: the guide says so; nothing enforces it | Operator confirms the practice; API refuses that login | Local database |
| OPS-18 | The design corrections DCR-01 to DCR-07 are resolved in a signed Stage 2 revision, each before the gate it affects | Building from a known-wrong design repeats its errors | Freeze record §7 | Unresolved | I: the lines cited in each DCR | Set by DEC-11; new hashes recorded and affected matrix rows rechecked | Per DCR |

## Decision register

**All 11 are unresolved.** Recommendations are advice, not defaults, and nothing in this contract assumes one has been accepted.

| ID | Question | Why it matters | Evidence | Options | Implications | Blocks |
|---|---|---|---|---|---|---|
| DEC-01 | May an administrator give themselves the pharmacist role? | One person could then approve clinical records alone | `supabase/migrations/20261031000200_clinical_database.sql:296-299`; self-grant seen working on 18.6 | **A** Allow, audited (today). **B** Forbid self-grants. **C** Forbid holding both roles | B needs a new migration, and two cooperating administrators could still get around it. C is stricter but needs more people. The database owner can bypass all three. **Recommended: B** | Relying on any approval. Not G2 |
| DEC-02 | Must the person who confirms a record be someone other than its author? | The role check works, but nothing makes the review independent | `docs/database.md:56`; same migration, lines 252-268 | **A** No: a pharmacist may confirm their own draft (today). **B** Yes: require a different pharmacist | B needs at least two pharmacists and a migration that records the author. If DEC-01 stays at A, an administrator can still get around B. **Recommended: B** | Relying on any approval. Not G2 |
| DEC-03 | Which database is Stage 2 built and tested on? | The frozen design names local Supabase on PostgreSQL 17; you chose local PostgreSQL 18 | Design lines 60, 1673 and 1679; [local PostgreSQL decision](../decisions/2026-12-29-local-postgresql.md) | **A** Signed revision naming local PostgreSQL 18. **B** Keep Supabase 17 for Stage 2 testing | Settles the test environment only; the DCRs are separate. A needs a signed revision. B needs Docker and tests on a different version from the one in use. **Recommended: A** | **G2** |
| DEC-04 | Which disposable database is G2 run in: a separate one, or `clinova_dev`? | The design requires a disposable database and rolls G2 back by dropping it. This concerns testing, not where `case_store` finally lives | Design lines 1878-1882; freeze record §9; `db/local/baseline.sql` | **A** Separate database. **B** Inside `clinova_dev` | B would put clinical data at risk on rollback, and `verify.sql` would report the new schema as an unexpected change. **Recommended: A** | **G2** |
| DEC-05 | Does being on the Telegram allowlist mean the user is a pharmacist? | The two identity systems are not linked | `src/api/workflow-service.js:56`; `n8n/build/s01_route_incoming.js:53-60` | **A** No: allowlist means "may test" only. **B** Yes, by operator policy. **C** Link each Telegram ID to a database person | A is safest while only synthetic data is used. C is new design work. **Recommended: A for now** | Linking cases to clinical records or approvals. Not G2 |
| DEC-06 | Is LIM-01 (the value is not shown before confirming) acceptable beyond synthetic testing? | Users confirm a type, such as "patient or medication observation", without seeing the value | `n8n/build/s43_restricted_status.js:17-20`; OD-3 record line 81 | **A** Keep the frozen behavior. **B** Show the staged value and conflict choices | A keeps values out of replies, but mistakes are harder to notice. B changes the frozen response format and the "no clinical values" rule, so it needs a design revision and privacy review. The user's own message already shows what they typed. **Recommended: A for synthetic testing; revisit before real use** | Real use. Not Stage 2, unless B is wanted in it |
| DEC-07 | Can a user cancel a staged change? | A mistake blocks the case until it expires | Design line 1191; S2-CF-08 | **A** No: wait or start a new case (frozen design). **B** Add a cancel command | B needs a design revision, and cancelling must raise the revision or add a sequence number. **Recommended: A for Stage 2** | G4 and G5 if B |
| DEC-08 | May n8n automatically resend the same update after a 503? | Recovery from a lost response needs the same update sent again | Design line 183 cites "OD-2", but OD-2 (line 2099) covers something else; lines 1484-1490 describe retries; Stage 1 forbids them | **A** No automatic retry. **B** At most three attempts with the identical request, as in §11.5, only after Stage 2 receipts exist | With A, the user can still confirm by typing the revision and kind, but a lost `/case_new` reply leaves an unknown case. B is unsafe before receipts exist. **Recommended: B from G5, none before** | **G4** |
| DEC-09 | Do you accept the design's provisional values for the other 12 open Stage 2 decisions? | G1 is signed, but its evidence list asks for every decision to be resolved, and no signed list was found | Design lines 1874 and 2095-2109 | **A** Accept all as written. **B** Change named ones. **C** Leave open until each gate | This does not reopen G1. Two matter soon: denial limit 10 per minute (OD-1) and 20 live cases (OD-4). **Recommended: A** | G2 housekeeping; G5 and G8 in substance |
| DEC-10 | How long are clinical records, clinical audit, feedback and stored queries kept, and who may delete them? | No rule exists, and one table can hold patient details | `supabase/migrations/20261031000200_clinical_database.sql:328` | No option is established in the sources | Needs privacy and legal input. **Recommended: decide before real data; forbid real data until then** | Any real data. Not G2 |
| DEC-11 | Do you authorize a new Stage 2 design revision that resolves DCR-01 to DCR-07? | The design is frozen; any edit needs a new revision and your signature | Freeze record §7 | **A** One revision for all seven, together with DEC-03 if you choose its option A. **B** Separate revisions as each gate approaches. **C** No revision: record each as an accepted defect | A change reopens G1, so G2 would wait for your new signature. DCR-01 to DCR-03 affect the first migration or its proof. **Recommended: A** | **G2** for DCR-01 to DCR-03; later gates for the rest |

**The 12 open Stage 2 decisions covered by DEC-09** (design lines 2098-2109):

| ID | Subject | Design's proposed value | Blocks |
|---|---|---|---|
| OD-1 | Limit on repeated denials | 10 per 60 seconds, provisional | G5 tuning |
| OD-2 | Database check on audit reason codes | Application check only | None |
| OD-4 | Live cases per actor | 20, provisional | G5 or G8; see DCR-05 |
| OD-5 | Stronger audit tamper evidence | Accept trust in the owner | None |
| OD-6 | What runs the purge | External scheduler | G8 |
| OD-7 | Clear content when a case expires | Keep until purge | None |
| OD-8 | Recording failed purges | Detect by absence | None |
| OD-9 | Emergency audit reading | Owner session | None |
| OD-10 | Real patient data and clinical output | Stay disabled | Any real deployment |
| OD-11 | Restore and data-handling policy | Formalize before real data | OD-10 |
| OD-12 | Where the allowlist lives | Static configuration | None |
| OD-13 | Signing-key rotation | Hard cutover | None |

OD-3 is closed: Option A.

## Corrections needed in the frozen design

Found by reading. **None has been applied.** Every one changes a frozen file, so under freeze record §7 each needs a new revision number, a delta review, new hashes and your signature. [DEC-11](#decision-register) asks for that authority.

**DEC-03 does not replace these.** It decides only which database Stage 2 is tested on. Six of the seven are needed whichever way you answer it; DCR-02 is the exception.

| ID | Formerly | Finding and exact location | Effect | Proposed correction | Needed before | Depends on DEC-03? |
|---|---|---|---|---|---|---|
| DCR-01 | ENG-01 | Design line 1179 and OD-3 record line 39 say the database keeps `pending_created_at` set or empty with the other pending fields. The table's checks (design lines 397-403) do not include it | The migration as sketched would not enforce its own rule | Add the check | G2 | No |
| DCR-02 | ENG-02 | Design lines 368 and 1625, and matrix line 58, prove `case_store` is isolated partly by its absence from Supabase's web API settings | Local PostgreSQL has no such API, so that proof shows nothing there | Prove isolation by grants | G2 | **Yes**, needed if A |
| DCR-03 | ENG-03 | Design line 784 checks table grants only for `clinova_runtime` and `PUBLIC` | A mistaken grant to another role, such as `authenticated`, would go unnoticed. Row-level security hides rows but does not stop `TRUNCATE` | Fail on any unexpected grantee | G2 grant review, G6 check | No |
| DCR-04 | ENG-04 | Design line 183 cites OD-2 for automatic retries, and matrix line 112 cites OD-1 for the reject command. Neither covers that topic (design lines 2098-2099) | The retry decision has no owner in the design | Correct both references and record DEC-08's answer | G4 | No |
| DCR-05 | ENG-05 | Design line 2100 and matrix line 331 say OD-4 blocks G5. Design line 1867 and freeze record line 158 say G8 | Unclear when it must be settled | State one gate | G5 | No |
| DCR-06 | ENG-06 | Design line 1799 defines S2-T-A04, the test that refuses a token. The matrix lists it only as part of a test family (line 42); no requirement row cites it | The key token test could be missed at acceptance | Cite it in S2-CF-04 or S2-ER-01 | G7 | No |
| DCR-07 | New | The OD-3 record (line 71) requires a new command form and a reply without a token. Work lists for G4 and G7 in design §14.3 mention neither the renderer nor the command form, and G4 is the only gate allowed to touch n8n (matrix line 215). No renderer handling of `rate_limited` is described | Stage 2 confirmations and `rate_limited` would appear as "Service unavailable" | Assign the command and renderer changes to a gate, and release them with G7 | G4 | No |

## Evidence index

Generated from the files at commit `e73cceb`. Numbers are line numbers.

| Test file | Cited tests |
|---|---|
| `tests/actor-assertion.test.js` | ASSERT-01: 20 · ASSERT-03: 47 · ASSERT-04: 66 · ASSERT-05: 77 · ASSERT-06: 90 · ASSERT-07: 101 · ASSERT-08: 116 |
| `tests/api-runtime.test.js` | RUNTIME-02: 40 · RUNTIME-07: 126 · RUNTIME-08: 145 |
| `tests/database/config.test.js` | DB-CONFIG-03: 41 · DB-CONFIG-04: 50 · DB-CONFIG-05: 57 |
| `tests/database/local-setup.test.js` | LOCAL-02: 28 · LOCAL-03: 43 · LOCAL-05: 78 · LOCAL-04: 84 |
| `tests/database/postgres-live.mjs` | PG-LIVE: 18 |
| `tests/database/postgres.test.js` | PG-03: 68 · PG-04: 88 · PG-05: 104 · PG-08: 169 |
| `tests/phase1-safety.test.js` | P1-01: 25 · P1-02: 31 · P1-04: 45 · P1-07: 65 · P1-09: 82 · P1-11: 95 · P1-13: 110 · P1-14: 116 · P1-15: 120 · P1-16: 125 · P1-17: 134 · P1-18: 142 · P1-19: 148 · P1-20: 165 · P1-21: 178 · P1-25: 207 |
| `tests/workflow-integration.test.js` | API-01: 59 · API-02: 75 · API-04: 95 · API-05: 104 · API-06: 117 · API-07: 128 · API-08: 137 · API-09: 146 · API-12: 180 · API-15: 208 · API-16: 216 · API-17: 226 · API-18: 231 · API-19: 239 · API-S1-01: 285 · API-S1-02: 302 · API-S1-03: 326 · API-S1-05: 355 · API-S1-06: 373 · API-S1-07: 388 |
| Cited as whole files | `tests/interaction-engine.test.js`, `tests/patient-renal.test.js`, `tests/database/migrations.test.js`, `tests/n8n-cloud.test.js`, `tests/label-retrieval.test.js`, `tests/database/postgres-tls.test.js` |

**Stage 2 requirements**, in `docs/designs/phase-1.5-stage2-acceptance-matrix.md`: S2-DB-03: 60 · S2-DB-08: 65 · S2-ID-01: 72 · S2-ID-02: 73 · S2-ID-05: 76 · S2-ID-08: 79 · S2-ID-12: 83 · S2-ID-13: 84 · S2-ID-14: 85 · S2-TX-03: 93 · S2-TX-04: 94 · S2-TX-09: 99 · S2-CF-01: 105 · S2-CF-02: 106 · S2-CF-04: 108 · S2-CF-06: 110 · S2-CF-08: 112 · S2-AU-01: 119 · S2-AU-02: 120 · S2-AU-03: 121 · S2-AU-04: 122 · S2-AU-05: 123 · S2-AU-06: 124 · S2-RT-01: 131 · S2-RT-03: 133 · S2-RT-05: 135 · S2-RT-06: 136 · S2-SEC-01: 143 · S2-SEC-02: 144 · S2-SEC-04: 146 · S2-SEC-05: 147 · S2-SEC-07: 149 · S2-ER-01: 158 · S2-ER-04: 161 · S2-ER-05: 162 · S2-ER-06: 163 · S2-ER-07: 164 · S2-ER-08: 165 · S2-OPS-01: 171 · S2-OPS-02: 172 · S2-OPS-03: 173 · S2-OPS-04: 174 · S2-TM-01: 181 · S2-TM-02: 182 · S2-TM-04: 184 · S2-GT-02: 212 · S2-GT-03: 213 · S2-OP-04: 227 · S2-OP-05: 228 · S2-OP-06: 229 · S2-OP-07: 230.

**Short names used above:** *Clinical migration* is `supabase/migrations/20261031000200_clinical_database.sql`; *freeze record* is `docs/designs/phase-1.5-stage2-design-freeze.md`; *OD-3 record* is `docs/designs/phase-1.5-stage2-od3-decision.md`; *consolidated review* is `consolidated_review_report.md` (C-01 at line 30, C-02 at line 35).

## Approval

| Field | Value |
|---|---|
| Status | **DRAFT — NOT APPROVED** |
| Decisions made | None. DEC-01 to DEC-11 are unresolved |
| Approved by | |
| Date | |
