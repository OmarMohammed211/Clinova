# Stage 2 design revision 9 — correction for the 21st case

**Status: approved by the operator and applied on 2026-12-29.** The two files in section 3 are authoritative; this one records what changed. Revision 8 and matrix revision 3 are kept unchanged.

## 1. What changes

A user may have 20 open cases. Revision 8 refuses the 21st but says to keep a receipt for the refusal. A receipt must point at a real case, so PostgreSQL rejects the save and the user sees "Service unavailable". G3 showed this on a real server.

The operator chose option A on 2026-12-29: refuse without a receipt and keep the audit record.

| | Revision 8 | Revision 9 |
|---|---|---|
| Order | Claim the receipt, then count | Count, then claim |
| 21st case | Receipt kept; the save fails | Clear refusal, one audit record, no receipt |
| Same message sent again after a refusal | Recorded refusal returned | Counted again: refused again, or created if there is room |
| Same message sent again after a success | Same case returned | The same, even at the limit |

**Counting first needs one extra step.** At the limit, the service looks for an earlier receipt before refusing. Without that, repeating the message that created the 20th case would be refused instead of returning that case.

**Accepted small effects.** Every repeated refusal adds an audit record. If two different requests race for the last place, a repeat of one that is still being saved can be refused although its case is then created; sending it again returns the case.

## 2. What does not change

No table, permission, policy, migration, command or reply text. G2 is unaffected. The 116 requirements and 86 test IDs stay the same.

## 3. Files and evidence

| File | SHA-256 |
|---|---|
| `docs/designs/phase-1.5-stage2-persistent-case-storage-rev9.md` | `758cc7dc1ed1524c8d666571868785fb56962dab2b6e492ff55c729ad41f68d8` |
| `docs/designs/phase-1.5-stage2-acceptance-matrix-rev4.md` | `8bdeb296daef72c61fb9a4325bfa43ae23d5062ef115b494629f9de91ae2afdc` |

23 design edits and 7 matrix edits, listed below. The new order was tried in a temporary copy on a throwaway PostgreSQL 18.6 server: all 16 concurrency tests passed, including two for S2-T-I09. Nobody independent has reviewed it. The G3 stand-in and its S2-T-I09 test now match, which closes that known gap.

## 4. Design edits

Line numbers refer to revision 8.

**D-01** · line 4 · Bookkeeping

Replace, within the line:

```text
Revision 8, issued 2026-12-29 for operator approval — **not implemented**. It has no authority until the freeze record shows its approval, and G2 may not start until that record shows a new G1 closure. Neither is recorded here
```

with:

```text
Revision 9, issued 2026-12-29 for operator approval. It has no authority until the freeze record shows its approval and a new G1 closure. Gate status is recorded there, not here
```

**D-02** · line 5 · Bookkeeping

Replace, within the line:

```text
2026-12-29 (revision 8)
```

with:

```text
2026-12-29 (revisions 8 and 9)
```

**D-03** · line 7 · Bookkeeping

Replace, within the line:

```text
acceptance-matrix-rev3.md
```

with:

```text
acceptance-matrix-rev4.md
```

**D-04** · line 11 · Bookkeeping

Replace, within the line:

```text
**Revision.** 8 — moves
```

with:

```text
**Revision.** 9 — refuses `/case_new` at the live-case cap without a receipt, because a receipt must reference a real case (§5.4). The cap is now checked before the claim in §7.3. No table, grant or policy changes. Revision 8 — moves
```

**D-05** · line 19 · Bookkeeping

Replace, within the line:

```text
acceptance-matrix-rev3.md
```

with:

```text
acceptance-matrix-rev4.md
```

**D-06** · line 208 · Receipt rule

Replace, within the line:

```text
create or change state.
```

with:

```text
create or change state. One refusal has no receipt: `/case_new` at the live-case cap, which has no case to reference (§7.3).
```

**D-07** · line 253 · Step order

Replace, within the line:

```text
It claims the receipt first, inserts
```

with:

```text
It checks the live-case cap, claims the receipt, inserts
```

**D-08** · line 911 · Bookkeeping

Replace, within the line:

```text
acceptance-matrix-rev3.md
```

with:

```text
acceptance-matrix-rev4.md
```

**D-09** · line 1111 · Step order

Insert after that line:

```text
2. **Cap the actor's live cases, before the claim.** Without a bound, one authenticated actor can create rows without limit: every case is a durable row plus a receipt plus audit, retained 30 days after it expires.

` ` `sql
select count(*) as live
  from case_store.cases
 where actor_key = $1
   and expires_at > clock_timestamp();
` ` `

`live >= 20` → read the receipt for this event, as in step 4. If one exists, return its recorded outcome, so a repeat of an earlier success still returns that case, or `event_conflict` when the digest differs. If none exists, audit `case_created` (rejected, reason `case_limit_reached`, no `case_id`), return `invalid_input`, COMMIT. Nothing is claimed and no case is created.

This refusal has no receipt, because a receipt must reference a real case (§5.4) and there is none. A repeated delivery is therefore counted again: it is refused again, with another audit row, or it creates the case if room has appeared. Either is correct, because the first delivery changed nothing.

The bound is soft under concurrency: two simultaneous `/case_new` calls by the same actor can both count 19 and both insert, so the live set can reach 21 at most for that actor, and it decays as cases expire. A hard bound would require serialising the actor across transactions, which the design does not do (§7.6).

```

**D-10** · line 1112 · Step order

Replace, within the line:

```text
2. Claim
```

with:

```text
3. Claim
```

**D-11** · lines 1123-1133 · Step order

Replace:

```text
3. Zero rows claimed → read the existing receipt. Same digest and completed → return its `case_id`. Different digest → `event_conflict`. Not completed → `db_conflict`.
4. **Cap the actor's live cases.** Without a bound, one authenticated actor can create rows without limit: every case is a durable row plus a receipt plus audit, retained 30 days after it expires.

` ` `sql
select count(*) as live
  from case_store.cases
 where actor_key = $1
   and expires_at > clock_timestamp();
` ` `

`live >= 20` → audit `case_created` (rejected, reason `case_limit_reached`), complete the receipt as `invalid_input` with that reason, COMMIT, create nothing. The receipt is claimed first, so a duplicate delivery still returns the recorded rejection rather than re-counting. The bound is soft under concurrency: two simultaneous `/case_new` calls by the same actor can both count 19 and both insert, so the live set can reach 21 at most for that actor, and it decays as cases expire. A hard bound would require serialising the actor across transactions, which the design does not do (§7.6).
```

with:

```text
4. Zero rows claimed → read the existing receipt. Same digest and completed → return its `case_id`. Different digest → `event_conflict`. Not completed → `db_conflict`.
```

**D-12** · line 1354 · Audit entry

Replace, within the line:

```text
`case_id`, revision 0; rejected when the actor is at the live-case cap (reason `case_limit_reached`)
```

with:

```text
`case_id`, revision 0; rejected, with neither, when the actor is at the live-case cap (reason `case_limit_reached`)
```

**D-13** · line 1531 · Receipt rule

Replace, within the line:

```text
completed (rejection)
```

with:

```text
none
```

**D-14** · line 1601 · Step order

Replace, within the line:

```text
claims on the receipt key first, relying
```

with:

```text
claims on the receipt key before inserting the case, relying
```

**D-15** · line 1603 · Receipt rule

Replace, within the line:

```text
receipted as `invalid_input`/`case_limit_reached`;
```

with:

```text
as `invalid_input` with audit reason `case_limit_reached` and no receipt;
```

**D-16** · line 1787 · Test

Replace:

```text
| S2-T-I09 | The live-case cap refuses the 21st case with a receipted `invalid_input` | Seed 20 live cases, issue `/case_new`, assert status and that no case row was created |
```

with:

```text
| S2-T-I09 | The live-case cap refuses the 21st case with `invalid_input`, one audit row, no case and no receipt | Seed 19 live cases and create the 20th; repeat the 20th's event and get the same case, both afterwards and while the first is still open; issue a 21st twice and assert the status, both audit rows and the absence of a case or receipt; expire one case and assert the refused event can then create one |
```

**D-17** · line 1948 · Bookkeeping

Replace, within the line:

```text
G1 reopened by revision 8, see
```

with:

```text
G1 reopened by revision 9, see
```

**D-18** · line 2235 · Bookkeeping

Insert after that line:

```text
| 21st case (2026-12-29): refused without a receipt; the audit row remains | 9 | Found at G3. The alternative, receipts without a case, would weaken the §5.4 foreign key for every receipt |
```

**D-19** · line 2250 · Bookkeeping

Replace, within the line:

```text
its approval is recorded in the freeze record.
```

with:

```text
its approval is recorded in the freeze record. Revision 9 was issued the same day as a correction to §7.3; its approval is recorded there too.
```

**D-20** · line 2254 · Bookkeeping

Replace, within the line:

```text
Revision 8 reopens G1, and G2 may not start until the freeze record shows a new G1 closure.
```

with:

```text
Revision 9 reopens G1 until the freeze record shows a new closure. It changes no table, grant or policy, so the G2 migration is unaffected.
```

**D-21** · line 2262 · Bookkeeping

Insert after that line:

```text
| 9 | §7.3 checks the live-case cap before the claim and refuses without a receipt; §§4.3, 4.4, 9.3 and 11.2, `S2-TX-07`, `S2-TX-09` and S2-T-I09 follow |
```

**D-22** · line 2275 · Bookkeeping

Insert after that line:

```text
| 9 | One correction | The refused 21st case could not be receipted; found at G3 on real PostgreSQL |
```

**D-23** · line 2279 · Bookkeeping

Replace, within the line:

```text
acceptance-matrix-rev3.md
```

with:

```text
acceptance-matrix-rev4.md
```

## 5. Matrix edits

Line numbers refer to matrix revision 3.

**M-01** · line 3 · Bookkeeping

Replace, within the line:

```text
persistent-case-storage-rev8.md` (revision 8)
```

with:

```text
persistent-case-storage-rev9.md` (revision 9)
```

**M-02** · line 4 · Bookkeeping

Replace, within the line:

```text
Revision 3, issued 2026-12-29 with design revision 8;
```

with:

```text
Revision 4, issued 2026-12-29 with design revision 9;
```

**M-03** · line 4 · Bookkeeping

Replace, within the line:

```text
No requirement is accepted and no test has been run.
```

with:

```text
No requirement is accepted. Test results are kept in `docs/evidence/`.
```

**M-04** · line 5 · Bookkeeping

Replace, within the line:

```text
2026-12-29 (revision 3)
```

with:

```text
2026-12-29 (revisions 3 and 4)
```

**M-05** · line 99 · Receipt rule

Replace, within the line:

```text
receipted as `invalid_input`/`case_limit_reached`;
```

with:

```text
as `invalid_input` with audit reason `case_limit_reached` and no receipt;
```

**M-06** · line 99 · Test

Replace, within the line:

```text
assert no case row is created
```

with:

```text
assert no case row and no receipt is created, and that a repeat of an earlier success still returns its case
```

**M-07** · line 341 · Bookkeeping

Insert after that line:

```text

**Revision 4 — 2026-12-29.** Delta review against design revision 9. Re-issued `S2-TX-09`: the refused 21st case has no receipt. Counts are unchanged at 86/28/2/0, as are the 116 rows and all test IDs. The revision-3 file is preserved unchanged at `docs/designs/phase-1.5-stage2-acceptance-matrix-rev3.md`.
```
