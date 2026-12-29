# Phase 1 completion and verification report

**DRAFT — NOT APPROVED — REQUIRES OPERATOR REVIEW**

**Date:** 2026-12-29, revised after operator review. **Repository:** commit `e73cceb`, branch `arena/c724e3ea-clinova`, three local commits not pushed.

## Result

All eight review findings are addressed in the documents. Two leave work that Phase 1 may not do: a missing allowlist test (COR-03) and seven corrections to the frozen design (COR-07). The contract still needs your decisions and approval.

- [Safety contract, draft 2](SAFETY_CONTRACT_DRAFT.md)
- [Correction register](PHASE1_CORRECTION_REGISTER.md)
- [Unresolved decision register](SAFETY_CONTRACT_DRAFT.md#decision-register)

## Repository baseline

`1980817` was the baseline when Phase 0 ran. Three commits followed. All were made before Phase 1 began.

| Local time (+02:00) | Event | What it changed |
|---|---|---|
| 2026-12-19 10:47:49 | `1980817`, Phase 0 baseline | |
| 2026-12-29 12:59:33 | `e5c68aa` | Status wording in the Stage 1 record |
| 2026-12-29 12:59:37 | `9abcd7c` | Local PostgreSQL work: `db/local/`, one new test file, `.env.example`, `README.md`, documents |
| 2026-12-29 13:00:08 | `e73cceb`, current HEAD | The session report |
| **2026-12-29 13:08:26** | **Phase 1 request received** | |

**Between the baseline and Phase 1,** 17 files changed. They include a test, local SQL and the `.env.example` template. Nothing changed under `src/`, `supabase/` or `n8n/`, and `package.json` is the same.

**During Phase 1, no commit was made and no tracked file changed:**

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
| Authentication and authorization (AUTH) | 8 | 3 | 2 | 3 | 16 |
| Data (DATA) | 3 | 6 | 9 | 1 | 19 |
| Audit and retention (AUD) | 1 | 2 | 4 | 1 | 8 |
| Integration (INT) | 7 | 2 | 2 | 1 | 12 |
| Operations (OPS) | 4 | 6 | 5 | 3 | 18 |
| **Total** | **30** | **23** | **23** | **9** | **85** |

Draft 1 had 84 requirements, 35 of them implemented. Five were lowered for weak evidence, SAF-11 was narrowed, and OPS-18 was added. "Implemented" does not mean deployed, production-ready or clinically valid.

## Unresolved decisions

All 11 are open.

| When | Decisions |
|---|---|
| Before Stage 2 database work (G2) | **DEC-03** test database · **DEC-04** which disposable database · **DEC-09** the 12 open design decisions · **DEC-11** a design revision for DCR-01 to DCR-07 |
| Before relying on clinical approvals | **DEC-01** administrators making themselves pharmacists · **DEC-02** independent reviewer |
| Before the Stage 2 workflow change (G4) | **DEC-07** cancelling a change · **DEC-08** automatic resend |
| Before real use | **DEC-05** meaning of the allowlist · **DEC-06** hidden values · **DEC-10** clinical record retention |

## Discrepancies in other documents

Left unedited, because this phase covers only the Phase 1 documents:

1. `docs/project/CURRENT_STATE.md` still gives `1980817` as the observed commit and says tests are unchanged since `e9bc684`.
2. `docs/clinical-safety.md` says no interaction checker exists. A logic-only engine does, with no data source.
3. The frozen design says the G1 signature is pending. The freeze record closed G1 on 2026-11-10.
4. The API's 30-second handler limit exceeds the server's 10-second request limit. Stage 2 replaces both.

## Evidence still needed

| Evidence | Requirement |
|---|---|
| A repository test that the API refuses a signed, unlisted actor | AUTH-06 |
| Setup, access check and live test on your own PostgreSQL server | OPS-08 |
| n8n Cloud failure cases: bad signature, outage, duplicate | INT-12 |
| The November negative cases repeated on version 18 | AUTH-11 |
| Which addresses your PostgreSQL server accepts | OPS-07 |
| All 116 Stage 2 acceptance rows; none is verified | G2 to G8 |

## Blockers

- **Master plan Phase 2** needs your explicit approval of this contract. No decision above blocks it.
- **Stage 2 gate G2** needs DEC-03, DEC-04, DEC-09 and DEC-11, then a signed design revision.

## Acceptance checklist

| Item | Result |
|---|---|
| Baseline reconciled; no commits or tracked changes in Phase 1 | Pass |
| Database, schemas and tables described correctly | Pass |
| Allowlist path traced | Pass |
| API allowlist refusal covered by a repository test | Needs evidence |
| SAF-11 consistent with the frozen design, with the limitation stated | Pass |
| Role enforcement separated from independent review | Pass |
| Administrator self-grant and independent reviewer | Needs operator decision |
| Stage 1 and Stage 2 replies separated; Stage 2 tokens prohibited | Pass |
| Six tables and receipt storage confirmed | Pass |
| Design corrections traceable | Pass |
| Design corrections applied through a signed revision | Needs operator decision |
| C-01 and C-02 traceable | Pass (AUTH-09, AUTH-10) |
| Your own PostgreSQL server, and n8n Cloud failure cases | Needs evidence |
| Independent review of the Phase 1 documents | Needs evidence |
| Implementation, database, workflow or deployment changes | Not applicable: none authorized or made |
| Safety contract approval | Needs operator decision |

## Recommendation

The contract is ready for your review again. Phase 1 is **not** marked approved, and Phase 2 has not started.
