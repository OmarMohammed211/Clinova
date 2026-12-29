# Phase 1 correction register

**Phase 1 approved by the operator on 2026-12-29**

**Date:** 2026-12-29. Every finding from the operator's review of contract draft 1, and what was done. Corrections were made only in the Phase 1 documents. The operator's later decisions are in the [decision record](../decisions/2026-12-29-phase1-safety-decisions.md).

## Operator findings

| ID | Finding | What the check showed | Resolution | State |
|---|---|---|---|---|
| COR-01 | Reconcile `e73cceb` with baseline `1980817` | Three commits separate them, all made before Phase 1 began. Phase 1 made none | Timeline and evidence in the [report](PHASE1_COMPLETION_REPORT.md#repository-baseline) | Closed |
| COR-02 | Database wording | Draft 1 wrongly said the clinical records were in "a separate database". They are in the same database, `clinova_dev` | Sections A and B corrected; schema table added | Closed |
| COR-03 | Allowlist tracing | The API has its own list and check, but no repository test covers it. n8n's role label is never sent | Section D now has the full path and a one-off probe result. AUTH-06 was partially implemented until test API-S1-09 was added on 2026-12-29 | Closed |
| COR-04 | SAF-11 conflicts with DEC-06 | The frozen design never shows the value being confirmed | SAF-11 narrowed to case, revision and type. The gap is recorded as LIM-01. DEC-06 asks only whether that is acceptable beyond synthetic testing | Closed. DEC-06 decided: A |
| COR-05 | Clinical approval | The pharmacist role is enforced; independent review is not | Section D separates the two. AUTH-13 covers the role, AUTH-15 independence | Closed. DEC-01 and DEC-02 decided: B |
| COR-06 | Stage 1 and Stage 2 replies mixed together | Draft 1 had one combined list | Section I now has two contracts, with rules against generating, transmitting, storing or accepting tokens in Stage 2 | Closed |
| COR-07 | ENG-01 to ENG-06 need their own identifiers | All six change frozen files. Only one depends on DEC-03 | Renamed DCR-01 to DCR-06 with exact lines and gates. New DEC-11 and OPS-18 | Closed. Design corrected in revision 8 |
| COR-08 | Six tables and receipt storage | Six confirmed. Receipts are rows in `case_store.case_events` | Section G lists each table and the receipt columns by line | Closed |

## Design corrections

All eight are resolved in [design revision 8](../designs/phase-1.5-stage2-persistent-case-storage-rev8.md) and matrix revision 3, approved 2026-12-29. That revision also adds DCR-09 and RP-14. None is built. Full detail is in the [contract](SAFETY_CONTRACT_DRAFT.md#corrections-needed-in-the-frozen-design).

| ID | Formerly | Subject | Needed before | Depends on DEC-03? |
|---|---|---|---|---|
| DCR-01 | ENG-01 | Missing check on pending changes | G2 | No |
| DCR-02 | ENG-02 | Isolation proof relies on Supabase | G2 | Yes |
| DCR-03 | ENG-03 | Grant check misses other roles | G2 and G6 | No |
| DCR-04 | ENG-04 | Two wrong decision references | G4 | No |
| DCR-05 | ENG-05 | OD-4 assigned to two gates | G5 | No |
| DCR-06 | ENG-06 | Token-refusal test not tied to a requirement | G7 | No |
| DCR-07 | New | No gate is assigned the Stage 2 command and renderer changes | G4 | No |
| DCR-08 | New, from DEC-07 | Add a cancel command. An addition, not a defect | G2 or G4 | No |

## Further corrections found during this revision

| ID | Draft 1 said | Corrected to | Reason |
|---|---|---|---|
| COR-09 | SAF-03 implemented | Partially implemented | Only the author checked the documents |
| COR-10 | SAF-09 implemented | Partially implemented | Tests cover replies, not the missing AI connection or authorization |
| COR-11 | AUD-08 implemented | Partially implemented | It rested on this contract's own wording |
| COR-12 | OPS-03 implemented | Partially implemented | One pattern scan is not a lasting control |
| COR-13 | OPS-11 implemented | Partially implemented | Nothing enforces approval; upgrades are untested |
| COR-14 | DATA-12 cited API-06 | P1-16 only | API-06's duplicate is refused by the replay guard, before message ownership is checked |
| COR-15 | DATA-18 cited a live refusal | Offline test only | No record of that live check was found |
| COR-16 | Today's confirmation is bound to token and revision | Owner, case, token and revision | Incomplete |
| COR-17 | The database owner purges only through the purge role | The owner can purge directly | The design allows both (line 789) |
