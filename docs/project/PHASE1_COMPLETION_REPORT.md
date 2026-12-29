# Phase 1 completion and verification report

**Phase 1 approved by the operator on 2026-12-29**

**Date:** 2026-12-29, updated with the operator's decisions. **Evidence from:** commit `e73cceb`, branch `arena/c724e3ea-clinova`. Draft 2 was committed and pushed as `45b9c19` at the operator's request.

**Updated in Phase 2 (2026-12-29):** AUTH-06 is now implemented, with test API-S1-09, and discrepancy 4 below was wrong. See the [Phase 2 review](PHASE2_STAGE1_REVIEW.md).

## Result

All eight review findings are addressed in the documents. Two leave work that Phase 1 may not do: a missing allowlist test (COR-03) and seven corrections to the frozen design (COR-07). You have now decided DEC-01 to DEC-09 and DEC-11, and part of DEC-10. You approved the contract on 2026-12-29.

- [Safety contract, draft 3](SAFETY_CONTRACT_DRAFT.md)
- [Correction register](PHASE1_CORRECTION_REGISTER.md)
- [Decision record](../decisions/2026-12-29-phase1-safety-decisions.md)

## Repository baseline

`1980817` was the baseline when Phase 0 ran. Three commits followed. All were made before Phase 1 began.

| Local time (+02:00) | Event | What it changed |
|---|---|---|
| 2026-12-19 10:47:49 | `1980817`, Phase 0 baseline | |
| 2026-12-29 12:59:33 | `e5c68aa` | Status wording in the Stage 1 record |
| 2026-12-29 12:59:37 | `9abcd7c` | Local PostgreSQL work: `db/local/`, one new test file, `.env.example`, `README.md`, documents |
| 2026-12-29 13:00:08 | `e73cceb` | The session report |
| **2026-12-29 13:08:26** | **Phase 1 request received** | |

**Between the baseline and Phase 1,** 17 files changed. They include a test, local SQL and the `.env.example` template. Nothing changed under `src/`, `supabase/` or `n8n/`, and `package.json` is the same.

**Up to the commit of draft 2, Phase 1 had made no commit and changed no tracked file.** Commit `45b9c19` and this update contain documents only. The checks below were made before that commit:

| Check | Result |
|---|---|
| `git reflog` | The last entry is `e73cceb` at 13:00:08 |
| `git diff HEAD` and `git diff --cached` | Empty |
| `git status --short` | Only new files: the Phase 1 documents and your master plan, which was already there |
| Files newer than the last commit, including ignored ones but not `node_modules` | Only the Phase 1 documents |
| Session log since 13:08:26 | File writes only to the Phase 1 documents and temporary scripts. No commit, push, `psql`, Supabase or n8n command |
| Frozen design and matrix hashes | Match the freeze record |

**Limits of this proof.** Git cannot show credentials, environment variables, database servers or n8n Cloud. For those, the evidence is the session log, which has no command that touches them. One older Git stash, on `main`, was left alone.

## Verification performed

| Kind | What | Result |
|---|---|---|
| **Run in this revision** | `npm test` | 190 passed, 0 failed, 0 skipped |
| | One-off allowlist probe: in memory, real verifier and API, public test keys, no database | Signed but unlisted: 400. Same actor listed: 200. Wrong key: 401 |
| | Consistency checks on the contract | See below |
| **Run earlier on 2026-12-29, not repeated** | Live test, access check and password logins on a disposable PostgreSQL 18.6, since deleted | Passed |
| **Reported by the operator, November 2026** | PostgreSQL 17.11 test 1/1, negative cases 15/15, Cloud publication, Telegram delivery | Not independently observed |
| **Read only** | Everything marked I in the contract, including all design findings | Shows what is written, not that it works |

The offline tests use an in-process database or fakes. They do not prove real PostgreSQL permissions. The probe is not kept in the repository, so it does not protect against later changes.

**No independent review of these Phase 1 documents has been done.** The author also made the corrections.

## Requirements by status

| Group | Implemented | Partially implemented | Planned | Unresolved | Total |
|---|---|---|---|---|---|
| Safety (SAF) | 7 | 4 | 1 | 0 | 12 |
| Authentication and authorization (AUTH) | 9 | 3 | 4 | 0 | 16 |
| Data (DATA) | 3 | 6 | 10 | 0 | 19 |
| Audit and retention (AUD) | 1 | 2 | 4 | 1 | 8 |
| Integration (INT) | 7 | 2 | 3 | 0 | 12 |
| Operations (OPS) | 4 | 7 | 7 | 0 | 18 |
| **Total** | **31** | **24** | **29** | **1** | **85** |

Draft 1 had 84 requirements, 35 of them implemented. In draft 2, five were lowered for weak evidence, SAF-11 was narrowed, and OPS-18 was added. In draft 3, your decisions moved eight from unresolved to planned or partially implemented. No code changed. "Implemented" does not mean deployed, production-ready or clinically valid.

## Decisions

Ten of the 11 are made. The full record is in the [decision record](../decisions/2026-12-29-phase1-safety-decisions.md).

**Still open, all before real data (DEC-10):** how long to keep confirmed drug records, clinical audit and feedback, and whether the law requires patient records to be kept after discharge.

**Decided but not built:** administrators cannot make themselves pharmacists (DEC-01), a second pharmacist must approve (DEC-02), cancelling a change (DEC-07) and automatic resend (DEC-08). Today's software still behaves the old way.

## Discrepancies in other documents

Left unedited, because this phase covers only the Phase 1 documents:

1. `docs/project/CURRENT_STATE.md` still gives `1980817` as the observed commit and says tests are unchanged since `e9bc684`.
2. `docs/clinical-safety.md` says no interaction checker exists. A logic-only engine does, with no data source.
3. The frozen design says the G1 signature is pending. The freeze record closed G1 on 2026-11-10.
4. **Withdrawn.** This said the API's 30-second handler limit conflicts with the server's 10-second request limit. It does not: the 10 seconds covers receiving a request, and the 30 covers handling it.

## Evidence still needed

| Evidence | Requirement |
|---|---|
| Setup, access check and live test on your own PostgreSQL server | OPS-08 |
| n8n Cloud failure cases: bad signature, outage, duplicate | INT-12 |
| The November negative cases repeated on version 18 | AUTH-11 |
| Which addresses your PostgreSQL server accepts | OPS-07 |
| All 116 Stage 2 acceptance rows; none is verified | G2 to G8 |

## Blockers

- **Master plan Phase 2** has no blocker.
- **Stage 2 gate G2** needs a new design revision, prepared under DEC-11 and signed by you. It covers DCR-01 to DCR-08, PostgreSQL 18 and the accepted values.

## Acceptance checklist

| Item | Result |
|---|---|
| Baseline reconciled; no commits or tracked changes in Phase 1 | Pass |
| Database, schemas and tables described correctly | Pass |
| Allowlist path traced | Pass |
| API allowlist refusal covered by a repository test | Needs evidence |
| SAF-11 consistent with the frozen design, with the limitation stated | Pass |
| Role enforcement separated from independent review | Pass |
| Administrator self-grant and independent reviewer | Pass: decided, not built |
| Stage 1 and Stage 2 replies separated; Stage 2 tokens prohibited | Pass |
| Six tables and receipt storage confirmed | Pass |
| Design corrections traceable | Pass |
| Design corrections applied through a signed revision | Needs operator signature, once prepared |
| Retention for drug records, clinical audit and feedback | Needs operator decision, before real data |
| C-01 and C-02 traceable | Pass (AUTH-09, AUTH-10) |
| Your own PostgreSQL server, and n8n Cloud failure cases | Needs evidence |
| Independent review of the Phase 1 documents | Needs evidence |
| Implementation, database, workflow or deployment changes | Not applicable: none authorized or made |
| Safety contract approval | Pass: approved 2026-12-29 |

## Recommendation

Phase 1 is approved. Phase 2 started with the missing allowlist test (AUTH-06), which now exists.
