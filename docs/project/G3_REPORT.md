# Gate G3 report: verification harness

**Date:** 2026-12-29. **Status: accepted by the operator on 2026-12-29, with the gaps listed here.** G4 is not authorized.

G3 builds the test setup, not the service. Synthetic data only. This is not a production-readiness or clinical claim.

These figures include the correction made after acceptance. At acceptance, 55 IDs passed and 4 were known gaps.

## Result

| Design test IDs | Count |
|---|---|
| Pass | 56 |
| Known gap | 3 |
| Not yet: needs code from G4 to G7 | 27 |
| Fail | 0 |
| **Total** | **86** |

The result for each ID is in [`results.json`](../evidence/g3/results.json). The runner stops if an ID is neither run nor listed as later.

| Command | Result |
|---|---|
| `npm run test:case-store` | 47 of 50 tests pass, 3 known gaps, exit 0 |
| `npm run test:case-store:broken` | 8 of 8 deliberate faults caught, exit 0 |
| `npm test` | 191 passed, 0 failed, 0 skipped, exit 0 |

Set `G3_EVIDENCE=docs/evidence/g3` to write the evidence files again.

## A design defect, now corrected

**The refusal of a 21st case cannot be recorded as designed (S2-T-I09).** Design §7.3 step 4 says the refusal keeps a receipt but creates no case. Design §5.4 says a receipt must point at a real case. PostgreSQL refuses the commit (`23503`), so the user would see "Service unavailable" instead of a clear refusal. No 21st case is created, so this fails safely.

| Option | Change | Effect |
|---|---|---|
| **A (recommended)** | Refuse without a receipt; keep the audit record | Text change only. If Telegram repeats the message, the limit is checked again |
| B | Allow receipts without a case | Also needs a new migration, and weakens a rule that protects every receipt |

**The operator chose A on 2026-12-29.** [Design revision 9](../designs/phase-1.5-stage2-revision9-DRAFT.md) was approved the same day, and S2-T-I09 now passes. The text above describes revision 8.

## Gaps in the existing database client

Found in `src/db/postgres.js` and `src/db/config.js`. The case tables do not use this code yet. **Nothing was changed;** fixing these is G5 work.

| Test | Today | Design |
|---|---|---|
| S2-T-F03 | A connection that hit a time limit goes back into use | Throw it away (§7.7) |
| S2-T-D03 | `ROLLBACK` is sent after a `COMMIT` that failed | Send nothing after `COMMIT` (§13.9) |
| S2-T-D04 | The idle limit defaults to 10 seconds | 5 seconds (§4.8) |

These tests are marked as known gaps. When one is fixed, the runner fails until the mark is removed.

## What was built

| File in `tests/database/` | Purpose |
|---|---|
| `case-store-harness.mjs` | Throwaway server, two-connection ordering, lost-reply fault, fixed-seed generator |
| `case-store-flow.mjs` | **Test-only stand-in for the G5 code**, using the design's own statements |
| `case-store-live.mjs` | Schema, permissions, retention (from G2) |
| `case-store-concurrency.mjs` | Simultaneous requests, and 400 random commands |
| `case-store-faults.mjs` | Killed connections, lost replies, time limits, removed permissions |
| `case-store-run.mjs` | Report, and the deliberately broken builds |

Every suite uses the G2 guard and its own server, which is deleted afterwards. The broken builds run in temporary copies, never in the project files.

## Proof that the tests can fail

| Family | Fault put in | Caught by |
|---|---|---|
| I | Receipt key not deferred | S2-T-I08 and others |
| P | Service may change expiry | S2-T-P04 |
| R | Purge limit shortened | S2-T-R01 and others |
| H | Everyone may use the schema | S2-T-H04 |
| C | One message usable in two cases | S2-T-C06 |
| V | Cancel does not raise the revision | S2-T-V01 to V05 |
| F | Closing does not stop running work | S2-T-F08 |
| D | Deadline removed | S2-T-D02 |

One test can cover several IDs, so a fault marks all of them. On the first attempt the V and D faults were missed. The V test was missing a check, now added. The D fault was harmless, because PostgreSQL's own idle limit covered it, so a different one is used.

## What G3 does not show

- **The service itself is untested.** Simultaneous-request results come from the stand-in. They show that the database design works, and must be repeated with the real code at G5.
- **Families U, N and A have no tests yet.** Their code comes at G4, G5 and G7, so S2-GT-04 is shown for 8 of 11 families.
- **S2-TS-06, S2-TS-08, S2-TS-09 and S2-TS-10 are incomplete.** Provider failures, the full request deadline, the signed message format and log scanning need later code.
- No matrix row is marked accepted. Only the author has checked this work.

## Note for G5

Check expiry in a separate statement after the case is locked. Inside the locking statement, the clock is read before the wait, and an expired case looks live (shown by S2-T-C03).
