# Phase 1.5 / Stage 2 — Design Freeze Record

* **Freeze date:** 2026-11-10
* **Frozen by:** operator instruction, after section-by-section approval of design revisions 2, 4, 5 and 6
* **Nature:** a mutable register around two immutable artifacts. The artifacts below are frozen; this record may be appended to when a decision is taken.

## 1. Frozen artifacts

**Authoritative pair (current), approved 2026-12-29.**

| Artifact | Revision | SHA-256 | Bytes | Lines |
|---|---|---|---|---|
| `docs/designs/phase-1.5-stage2-persistent-case-storage-rev9.md` | 9 | `758CC7DC1ED1524C8D666571868785FB56962DAB2B6E492FF55C729AD41F68D8` | 209 094 | 2 287 |
| `docs/designs/phase-1.5-stage2-acceptance-matrix-rev4.md` | 4 | `8BDEB296DAEF72C61FB9A4325BFA43AE23D5062EF115B494629F9DE91AE2AFDC` | 38 859 | 345 |

The exact changes from revision 8 are in `docs/designs/phase-1.5-stage2-revision9-DRAFT.md`.

**Superseded later on 2026-12-29, preserved in place.** G2 was built and accepted against this pair.

| Artifact | Revision | SHA-256 | Bytes | Lines |
|---|---|---|---|---|
| `docs/designs/phase-1.5-stage2-persistent-case-storage-rev8.md` | 8 | `F7729534BC4BCC423EA8A1CFBD16A9E25B30812F971B74152B834B8D7FB3591A` | 207 500 | 2 279 |
| `docs/designs/phase-1.5-stage2-acceptance-matrix-rev3.md` | 3 | `459DBD610DEB597E0C19CA313377C69AA7638944C0090F55EBAB867B5AB5CF88` | 38 422 | 343 |

The exact changes from the pair below are in `docs/designs/phase-1.5-stage2-revision8-DRAFT.md`.

**Superseded 2026-12-29, preserved in place.** Records written before that date cite these files and their line numbers.

| Artifact | Revision | SHA-256 | Bytes | Lines |
|---|---|---|---|---|
| `docs/designs/phase-1.5-stage2-persistent-case-storage.md` | 7 | `CF362D271AAA8F95ED8CE20ED4AEDF80C8EBDEF54CAC890B6A5A382EA82B7CE4` | 193 293 | 2 180 |
| `docs/designs/phase-1.5-stage2-acceptance-matrix.md` | 2 | `341A870DA2DDB86AD5C7C2BD748A614B3E2E9186B60FEBCD5A3E3D6126355B69` | 36 106 | 341 |

**Superseded 2026-11-10, bytes preserved.** These are no longer authoritative, but the review record refers to them and they must remain verifiable at their original hashes.

| Artifact | Revision | SHA-256 | Preserved at |
|---|---|---|---|
| Design | 6 | `FE4C695C406BB777096796C79889F90B25AEEA628B5399932C2B3B3152D3FF18` | `egm_stage2_design/frozen-rev6/design-r6.md` |
| Matrix | 1 | `0D42E133CFC0EFD684B678E13B2DB454B740F0C0D18AEBBCE59B88B98C8710A3` | `egm_stage2_design/frozen-rev6/matrix-r1.md` |

The revision-6/1 bytes were copied before revision 7/2 was written, and the copies still hash to the values above. Revision 7 was produced by the OD-3 decision (`docs/designs/phase-1.5-stage2-od3-decision.md`); revision 2 of the matrix is the matching delta. No other change was made, and no test, build or deployment invoked these files.

A byte difference from a current hash means the freeze was broken, whatever the diff says. The working draft at `egm_stage2_design/design_draft.md` is **not** frozen; it is workspace history and carries no authority.

**Verification status.** Every hash above was computed by the author and reported to the operator. The operator acknowledged the revision-6/1 freeze **on the basis of that report and has not independently verified the files or their hashes** (2026-11-10). The revision-7/2 pair carries the same status: recorded, independently unverified. The revision-8/3 hashes were also computed by the author; the operator approved them on 2026-12-29 without stating whether they had checked them. The same holds for revision 9 and matrix 4. Either party may verify with:

```powershell
Get-FileHash docs/designs/phase-1.5-stage2-persistent-case-storage-rev9.md, `
              docs/designs/phase-1.5-stage2-acceptance-matrix-rev4.md -Algorithm SHA256
```

A mismatch is a broken freeze, not a clerical error.

**Historical baseline.** `docs/designs/phase-1.5-persistent-case-storage.md` remains untouched and historical. The two frozen artifacts above are the Stage 2 specifications; the baseline is context only.

## 2. Status vocabulary

These four lines are the only permitted summary of Stage 2. They are not interchangeable, and no report may collapse them.

| Statement | Current value |
|---|---|
| Design approved | **Yes** — operator approval of revision 6, section by section, 2026-11-10; amended to revision 7 by the OD-3 decision, and to revisions 8 and 9 by the approvals of 2026-12-29 |
| Implementation accepted | **No** — only gates G2 and G3 are accepted; G4 to G8 are not authorized |
| Requirements verified | **None** — 0 of 116 rows accepted. G2 tests have run; see `docs/project/G2_REPORT.md` |
| Clinical readiness | **Explicitly out of scope** — synthetic data only; clinical recommendations remain disabled |

A green automated suite would change only "requirements verified" for the rows it covers. It would not change "implementation accepted", and it can never change "clinical readiness".

## 3. Non-negotiables carried forward

1. **OD-3 was decided in writing, and stays decided unless re-opened in writing.** Option A (A-plain) was recorded on 2026-11-10 by Omar Mohammed. No implementation may re-open it, silently re-select it, or partially apply it: H1–H3 are one coupled change, and a comment that changes behaviour when copied is a breach.
2. **G1 closes explicitly after the OD-3 decision.** The decision is recorded and G1 was **closed** on 2026-11-10 for revision 7, **reopened** by revision 8, and **closed** again on 2026-12-29 for revision 8 and then for revision 9 (§8, §9). Design approval still did not authorize coding on its own: G1 was a separate signed act, and it authorizes G2 only.
3. **RR-1 and RR-2 stay in the implementation risk register.** The runtime credential can impersonate any actor through the actor GUC; the owner can rewrite audit. An exact privilege matrix does not reduce either.
4. **The eight gates stay sequential.** Automated tests cannot substitute for database, workflow, cloud or operational evidence. G3 proves the tests can fail; G8 requires a live acceptance run and an induced alert.
5. **The historical baseline stays untouched.** New work cites the frozen pair, never the baseline.

## 4. Pre-implementation hazards — change-control constraints

H1–H4 are **change-control constraints, not implementation notes**. They bind any future change to the frozen pair and to the code it describes, and they are cited when a change is proposed rather than discovered after it.

**H1–H3 are one coupled change.** The schema column, the staging statement and the API validator must move together under the OD-3 decision. No one of them may be changed alone as "cleanup", because each alone leaves the system in a state that is either unusable (H2 without H1) or silently wrong (H3 alone would reject a correct Option A response after the staging path changed).

These are the specific places where an implementer could silently select Option A, or ship a schema that cannot execute the decision. They are recorded because they sit inside the frozen text and must be resolved by the OD-3 decision, not by copying the nearest code block.

| ID | Hazard | Where | Required handling |
|---|---|---|---|
| H1 | The schema sketch is the **Option B shape**: `pending_token_hash` is non-null whenever `pending_kind` is set. Passing `null` under Option A violates that co-variance check. | §5.2, the check `(pending_kind is null) = (pending_token_hash is null)` | No migration may be authored before OD-3. Under A the check is relaxed or the column repurposed as an audit fingerprint; under B it ships as drawn |
| H2 | The staging statement writes `pending_token_hash = $4` with a comment saying "null under Option A". A copied statement under A fails H1. | §7.2 step 8 | The statement is specialised after OD-3; the comment is not an implementation instruction |
| H3 | `validResult` in `src/api/server.js` requires a UUID `confirmation_token` for `confirmation_required`. Under A the token is absent, so the validator would reject a correct response. | §11.1, G7 | The validator change is part of the OD-3 decision's blast radius, not an optional cleanup |
| H4 | Three matrix rows are `blocked` precisely because they cannot be written without OD-3: `S2-CF-03`, `S2-CF-07`, `S2-OD-02`. | Matrix §21 | Re-issue them as `test`/`review` after the decision; do not mark them satisfied retroactively |

Two further notes, not hazards but common misreadings:

- `S2-CF-04` (128-bit, constant-time, never logged) is written to hold under every form. Under A there is no credential to compare, so the row is satisfied vacuously rather than by a hidden token.
- The §7.2 pre-check for duplicate message ownership, and the §7.3 live-case cap, are form-independent. They are not part of the OD-3 blast radius.

## 5. OD-3 decision procedure

### 5.1 Required contents of the decision record

The next decision record is not a note; it is the artifact G1 closes against. It must contain all five of the following, and an incomplete record does not close G1.

| # | Content | Why it is required |
|---|---|---|
| 1 | **Selected option and rationale** (A, B1 or B2) | A recommendation is not a decision; the rationale is what a later reviewer tests the choice against |
| 2 | **Decision-maker and date** | An unattributed decision cannot be revisited or defended |
| 3 | **Exact effects** on schema, staging SQL, API validation and recovery path | H1–H3 are the blast radius; "decide later" leaves each of them half-applied |
| 4 | **Re-issued rows** `S2-CF-03`, `S2-CF-07`, `S2-OD-02` | They are `blocked` today; re-issuing them is the evidence the decision reached the matrix |
| 5 | **Explicit G1 closure** | Design approval never implied implementation authority, and it still does not |

### 5.2 Order of operations

1. Record the five items above.
2. Re-check `S2-CF-02` and `S2-CF-04` under the chosen form, and re-issue the three blocked rows as `test`/`review`.
3. Amend the frozen matrix only through the breaking-the-freeze procedure (§7): a new matrix revision, a delta review, and a fresh hash pair. **Do not edit the matrix in place and call it the same frozen revision.**
4. Close G1 with a reference to the decision record. G2 may not begin before that closure.

### 5.3 If B1 is selected

The record must state, in its own words and without softening:

- durable staging recovery is **given up** — the design records B1 as incompatible with it, because the credential cannot be stored in the receipt nor recovered from its hash;
- what the actor experiences after a lost `confirmation_required` response, and what, if anything, the operator does;
- whichever new mechanism is proposed to restore recovery (reversible storage, a credential-reissue command, or nothing), and that it is new scope requiring its own decision and receipt design.

Calling the trade-off a preference would conceal a documented defect. If B1 is chosen with no recovery mechanism, the record says the defect is accepted, not that it does not exist.

### 5.4 If A or B2 is selected

The record states how staging recovery is demonstrated: under A the retry re-reads `(revision, kind)`; under B2 the credential is re-derived from the locked pending row. It also states the schema change required by A (H1) and the validator change (H3), so neither is left as an implicit cleanup.

### 5.5 Outcome

**Satisfied on 2026-11-10.** OD-3 = **Option A (A-plain)**, decided by Omar Mohammed. The record is `docs/designs/phase-1.5-stage2-od3-decision.md`. It contains the five required contents of §5.1, the H1–H3 effects of §5.4, and the G1 closure block, which the operator signed on 2026-11-10. The three blocked rows were re-issued under matrix revision 2 (one to `test`, two to `review`); none was marked satisfied.

## 6. What this freeze does not authorize

No application code, migration, workflow edit, dependency, credential, database change, deployment, linked-cloud access or Git commit. The freeze is an editorial act: it fixes text, not permission.

As of the acknowledgment recorded in §8, **no implementation or repository action has been taken**: no file outside `docs/designs/` was written, no test was run, and no Git object was created.

## 7. Breaking the freeze

Any change to a frozen artifact reopens G1 and requires:

1. a new revision number and a delta review by the operator;
2. a fresh hash pair recorded here;
3. re-checking the affected matrix rows, including any that were `blocked`.

Silent edits are not permitted, including "just a comment" — H2 is exactly a comment that changes behaviour when copied.

## 8. Append log

| Date | Event | By |
|---|---|---|
| 2026-11-10 | Design and matrix frozen at the hashes in §1; hashes computed by the author | Operator instruction |
| 2026-11-10 | Freeze acknowledged on the basis of the report, explicitly **without independent verification** of the files or hashes; no repository action taken | Operator |
| 2026-11-10 | H1–H4 recorded as change-control constraints; H1–H3 declared one coupled change; decision-record contents and G1 closure condition fixed | Operator instruction, recorded by author |
| 2026-11-10 | OD-3 decided: **Option A (A-plain)** by Omar Mohammed; decision record issued with the five §5.1 contents and the H1–H3 effects | Operator decision, recorded by author |
| 2026-11-10 | Design advanced to revision 7 and matrix to revision 2; revision-6/1 bytes snapshotted to `egm_stage2_design/frozen-rev6/` and re-hashed at their original values; new hashes recorded in §1 | Author |
| 2026-11-10 | Matrix rows `S2-CF-02`, `S2-CF-03`, `S2-CF-04`, `S2-CF-07`, `S2-OD-02` re-issued; counts 85 test / 29 review / 2 partial / 0 blocked; no row marked satisfied | Author |
| 2026-11-10 | G1 closure **prepared and unsigned**. G2 and all implementation remain unauthorized | Author |
| 2026-11-10 | **G1 signed and closed** by the operator against design revision 7 and matrix revision 2; signature recorded in `phase-1.5-stage2-od3-decision.md` §6. Signed on the author's report, without independent hash verification. **G2 authorized; G3–G8 and implementation remain unauthorized** | Operator |
| 2026-12-29 | Design revision 8 and matrix revision 3 issued as new files; revision 7 and matrix 2 unchanged in place. Counts 86 test / 28 review / 2 partial / 0 blocked; 116 rows; no row accepted | Author, on operator instruction |
| 2026-12-29 | **Revision 8 and matrix 3 approved** as the authoritative pair, replacing revision 7 and matrix 2. Signed "omar". Whether the operator checked the hashes was not stated, so this record does not claim it | Operator, in writing |
| 2026-12-29 | **G1 reopened** by that approval. The new G1 closure is not signed, so G2's authorization is suspended | Operator, recorded by author |
| 2026-12-29 | **G1 signed and closed** against design revision 8 and matrix revision 3. **G2 authorized only, on a separate throwaway PostgreSQL 18 server.** Not authorized: G3 to G8, any change to the operator's own PostgreSQL server or `clinova_dev`, n8n publishing, deployment or real data. Whether the hashes were checked independently was not stated | Omar Mohammed, in writing |
| 2026-12-29 | **G2 accepted** on the evidence in `docs/project/G2_REPORT.md`, without independent review. No matrix row is marked accepted. G3 is not authorized | Operator, in writing ("yes"), recorded by author |
| 2026-12-29 | **G3 authorized only**, on a separate throwaway PostgreSQL 18 server | Operator, in writing (no name given in that message) |
| 2026-12-29 | **Design defect found at G3:** §7.3 step 4 keeps a receipt for a refused 21st case, but §5.4 requires every receipt to reference a case. Needs a signed revision before G5. Design unchanged | Author |
| 2026-12-29 | **G3 accepted** with the gaps listed in `docs/project/G3_REPORT.md`, without independent review. **Option A chosen** for the design defect: refuse the 21st case without a receipt. The design stays unchanged until a revision is signed. G4 is not authorized | Operator, in writing, recorded by author |
| 2026-12-29 | **Revision 9 and matrix 4 approved, and G1 closed against them.** They correct the refusal of the 21st case; no table, grant or policy changes, so the G2 and G3 acceptances stand. G4 is not authorized. Hash checking was not stated | Operator, in writing (no name given in that message), recorded by author |
| 2026-12-29 | Signed confirmation of the entry above: revision 9 (`758cc7dc…`) and matrix 4 (`8bdeb296…`) approved, G1 closed against them, G2 and G3 acceptances stay valid. Signed "Omar" | Operator, in writing |
| 2027-01-01 | **Local n8n preflight accepted and G4 authorized**, as written in design revision 9. Nothing is to be published. G5 to G8 are not authorized. Local n8n is the test target ([decision](../decisions/2027-01-01-local-n8n.md)) | Operator, in writing (no name given in that message), recorded by author |

## 9. Gate status

| Gate | Status | Evidence |
|---|---|---|
| G1 Design freeze | **Closed** 2026-12-29 for revision 9 and matrix 4 | Signed closure in §8. The 2026-11-10 closure (`phase-1.5-stage2-od3-decision.md` §6) covered revision 7 and matrix 2 only |
| G2 Schema, roles and policies | **Accepted** 2026-12-29 by the operator. See `docs/project/G2_REPORT.md` | Requires a separate throwaway PostgreSQL 18 server; produces the forward-only migration and its privilege-negative evidence |
| G3 Verification harness | **Accepted** 2026-12-29 by the operator, with its listed gaps | `docs/project/G3_REPORT.md`; 56 of 86 test IDs pass, 3 known gaps, 27 need later code |
| G4 Ingress v2 | **Authorized** 2027-01-01, not yet built. Nothing is to be published | OD-3 grammar is now fixed: `confirm <revision> <kind>` |
| G5 Repository | Not authorized | Follows G3 |
| G6 Readiness replacement | Not authorized | Must reproduce the old policy failing |
| G7 HTTP envelope | Not authorized | Tokenless `confirmation_required`; reject a token if present |
| G8 Operational activation | Not authorized | OD-6 is decided (external scheduler) but not yet in place. OD-4 is decided and belongs to G5 |

G1 authorizes G2 only. A closed G1 is not an implementation acceptance, and it changes nothing in the status vocabulary of §2.

**One deliberate staleness.** The frozen design's status line (line 4 of revision 7) says "G1 closure pending operator signature", because that was true when revision 7 was issued and hashed. It is not edited now: changing a frozen artifact to record a later event would invalidate the hash the operator signed against. The closure is recorded in the two mutable registers — `phase-1.5-stage2-od3-decision.md` §6 and §9 here. Read the design's line 4 as the issue-time state, not the current one.

The same applies to revisions 8 and 9 and matrices 3 and 4: their status lines say they were issued for approval. The approval is recorded in §8.

## 10. Decisions at the G1 closure of 2026-12-29

The design (§14.3) asks for a list of every decision at G1. All 13 are decided.

| Decision | Value | Decided |
|---|---|---|
| OD-3 | Option A: no confirmation token | 2026-11-10 |
| OD-1 | 10 denials per 60 seconds | 2026-12-29 (DEC-09) |
| OD-2 | Reason codes checked by the application only | 2026-12-29 (DEC-09) |
| OD-4 | 20 live cases per actor, enforced at G5 | 2026-12-29 (DEC-09, RP-05) |
| OD-5 | Accept trust in the owner for audit | 2026-12-29 (DEC-09) |
| OD-6 | External purge scheduler | 2026-12-29 (DEC-09) |
| OD-7 | Keep content until purge | 2026-12-29 (DEC-09) |
| OD-8 | Detect failed purges by absence | 2026-12-29 (DEC-09) |
| OD-9 | Emergency audit reading by an owner session | 2026-12-29 (DEC-09) |
| OD-10 | Real data and clinical output stay disabled | 2026-12-29 (DEC-09) |
| OD-11 | Formalize data handling before real data | 2026-12-29 (DEC-09) |
| OD-12 | Static allowlist | 2026-12-29 (DEC-09) |
| OD-13 | Hard cutover for key rotation | 2026-12-29 (DEC-09) |
