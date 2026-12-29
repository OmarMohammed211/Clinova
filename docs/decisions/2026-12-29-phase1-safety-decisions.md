# Phase 1 safety decisions

**Decided by the operator:** 2026-12-29. Recorded by the assistant from the operator's written answers.

These answers settle policy. The operator approved the [safety contract](../project/SAFETY_CONTRACT_DRAFT.md) separately, later the same day. Neither step signs a design revision or authorizes a migration, workflow change or gate.

| ID | Answer | Decision | What it still needs |
|---|---|---|---|
| DEC-01 | B | An administrator may not give themselves the pharmacist role | A new migration. Two cooperating administrators, or the database owner, could still get around it |
| DEC-02 | B | The approver must be a different pharmacist from the draft's author | A new migration that records the author, and at least two pharmacists |
| DEC-03 | A | Stage 2 is built and tested on local PostgreSQL 18 | A signed Stage 2 revision |
| DEC-04 | A | G2 runs in a separate throwaway database, never in `clinova_dev` | Nothing before G2 |
| DEC-05 | A | Being on the Telegram allowlist does not mean the user is a pharmacist. It means they may test with synthetic data | Nothing now |
| DEC-06 | A | Confirmations do not show the value, for synthetic testing | Must be revisited before real use |
| DEC-07 | B | A user can cancel a staged change | A signed Stage 2 revision (DCR-08). The assistant had recommended A |
| DEC-08 | B | n8n may resend the identical update after a 503, at most three attempts, only from G5 once receipts exist | A signed Stage 2 revision (DCR-04) and approval of the workflow change |
| DEC-09 | A | The design's values for OD-1, OD-2 and OD-4 to OD-13 are accepted as written | Copying into the signed revision |
| DEC-10 | Own words | **Partly decided.** See below | See below |
| DEC-11 | A | One Stage 2 revision may be prepared to resolve DCR-01 to DCR-07, together with DEC-03 | The operator's signature on the finished revision |

## DEC-10: retention

The operator's words: "the clinical records will last as long as the patients stays in the hospital the pharmacist dealing with the case can delete it".

**Recorded as:** patient-linked data is kept until the patient leaves hospital, and the pharmacist handling the case may delete it. In today's tables, that means stored queries (`clinical_queries`), the only clinical table designed to hold patient details.

**What this does not settle:**

| Data | Why the answer does not fit | State |
|---|---|---|
| Confirmed drug and interaction records, sources and approvals | They describe drugs, not patients, and cannot be changed or deleted by design | Open |
| Clinical audit | Append-only. Deleting it would remove the proof of who did what | Open |
| Pharmacist feedback | Linked to a drug, not a patient | Open |
| Stage 2 case data | The accepted design keeps it for 30 days after expiry, and only the purge may delete it. A case lasts at most 24 hours | Unchanged (DEC-09) |

**Before any real data:**

- Hospitals often have a legal minimum period for keeping records after discharge. Deleting at discharge may conflict with it. Privacy and legal advice is needed.
- The system has no record of admission or discharge, no link between a pharmacist and a patient's case, and no delete permission on stored queries. All three would be new, separately approved work.

Real patient data stays forbidden (OD-10).

## Points to settle in the detailed designs

- **DEC-02:** drafts can be edited by any pharmacist. If "author" means only the first writer, someone could rewrite a draft and approve their own changes. The assistant proposes counting everyone who edited it. Feedback review has the same gap and was not part of the question.
- **DEC-07:** the frozen design (line 1191) says a cancel must raise the case revision or add a staging sequence, so an old confirmation cannot apply to a new change.
- **DEC-08:** retries begin at G5, but G4 is the only gate allowed to touch n8n (matrix line 215). The revision must say which gate adds them.

## Later answers, 2026-12-29: Stage 2 revision 8

The operator answered 14 review points on the revision ("all recommended, except RP-07 = B") and then approved design revision 8 and matrix revision 3. The full list is in the [revision 8 draft](../designs/phase-1.5-stage2-revision8-DRAFT.md#2-review-points-answered). What changes or extends the decisions above:

- **DEC-04, clarified:** G2 runs on a separate throwaway PostgreSQL 18 **server**, not only a separate database, so no roles or credentials stay on the operator's server.
- **DEC-07:** the command is `cancel <revision>`. It raises the revision, and the user must reconcile again before `assess`.
- **DEC-08, confirmed:** three attempts in all, the first request and two resends, waiting 250 ms and 1 000 ms. G4 builds this; G7 publishes it.
- **DEC-11, extended:** the revision also covers DCR-08, DCR-09 (`MAINTAIN`) and RP-14 (the service may not update `expires_at`).

The approval reopened G1. The operator signed the new closure the same day, authorizing G2 only, on a separate throwaway PostgreSQL 18 server.
- **21st case (found at G3):** refuse it without a receipt and keep the audit record. Applied in design revision 9, approved the same day.
