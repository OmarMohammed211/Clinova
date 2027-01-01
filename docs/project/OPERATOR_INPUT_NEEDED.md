# What I need from you

**2026-12-29, updated 2027-01-01.** Fill in the blanks, or reply in chat. **Never send a password, token, key or connection string.** Synthetic data only.

This list authorizes nothing. Details are in the [revision 8 draft](../designs/phase-1.5-stage2-revision8-DRAFT.md).

| | What | Blocks |
|---|---|---|
| A | ~~14 answers on the draft~~ **Received 2026-12-29; the draft is updated** | Nothing |
| B | ~~Your two signatures~~ **Both received 2026-12-29.** G2 accepted the same day ([report](G2_REPORT.md)). G3 accepted and option A chosen the same day ([report](G3_REPORT.md)). Design revision 9 approved. **Nothing left to sign until G4** | Nothing |
| C | Test results. ~~OPS-08~~ **done 2026-12-29**, ~~INT-12~~ **done 2027-01-01, on local n8n** | AUTH-11: evidence for version 18 |
| D | An independent reviewer | Any claim of independent review |

## A. Answers on the draft

**Answered in writing on 2026-12-29:** all recommended, except RP-07 = B. The tables keep the wording you answered; "what the draft says now" means the draft before the update.

### These four matter most

| # | Question | Recommended | Other choice | Your answer |
|---|---|---|---|---|
| RP-07 | How many times may n8n resend after a 503? Your two instructions differ | **A.** Three resends, four requests in all (your latest brief) | B. Three requests in all (the DEC-08 record) | **B** |
| RP-06 | After a cancel, must the user confirm the medication list again before `assess`? | **A.** Yes, the safer choice | B. No, keep the earlier confirmation | A |
| RP-08 | When does the new n8n workflow go live? | **A.** Built at G4, published at G7 with the API | B. Published at G4. Confirmations would fail until G7 | A |
| RP-10 | Where does the G2 test database live? | **B.** A separate throwaway server. Deleting it removes everything | A. Your current server, in another database. This is what the draft says now. Two new roles stay after deletion | **B** |

### The rest

| # | Question | Recommended | Other choice | Your answer |
|---|---|---|---|---|
| RP-01 | Command name | **A.** `cancel` | B. `reject` | A |
| RP-02 | Revision shown after a cancel | **A.** The new one | B. The old one | A |
| RP-03 | Cancel audit entry | **A.** No field name; new reason `no_pending_operation` | B. Record the field name too | A |
| RP-04 | The three reply texts below | **A.** As written | B. Send your wording | A |
| RP-05 | Gate for the 20-case limit | **A.** G5 | B. G8 | A |
| RP-09 | Gate that builds reading of `confirm` and `cancel` | **A.** G5 | B. G4 or G7 | A |
| RP-11 | Which databases may the G2 script use? | **B.** Only names starting `clinova_g2_` | A. Any except `clinova_dev`. This is what the draft says now | B |
| RP-12 | Also check rights gained through role membership? | **A.** Yes | B. No, direct grants only | A |
| RP-13 | Give the reply texts their own test ID? | **A.** No, the n8n test script covers them | B. Yes, add `S2-T-N06` | A |
| New | Stop the service from being able to change a case's expiry time? Nothing uses that right | **B.** Yes, remove it | A. Leave it. This is what the draft says now | **B** |

Reply texts for RP-04:

- `Confirm the staged <kind>. Case: <case-id>. Confirm with /case <case-id> confirm <revision> <kind-code>. Cancel with /case <case-id> cancel <revision>.`
- `Staged <kind> cancelled; it was not applied. Case: <case-id>. Revision: <revision>.`
- `Too many requests. Wait <retry_after> seconds, then try again.`

## B. Signatures

**All done.** The order was:

1. ~~You answer A. I update the draft.~~ Done.
2. ~~You tell me to apply it.~~ Done. The frozen files stayed unchanged.
3. ~~You approve the two new files.~~ Done, 2026-12-29. You did not say whether you checked the hashes.
4. ~~You sign a new G1 closure.~~ Done, 2026-12-29. G2 is built, tested and accepted.

Revision 8 is committed (`c187515`).

## C. Test results

Send only the result lines.

### OPS-08: your own PostgreSQL server

Follow the [local setup guide](../local-postgresql.md).

| Step | Send me | Result |
|---|---|---|
| Version: run `show server_version;` | The number | 18.6 |
| Setup (guide step 2) | PASS or FAIL | PASS |
| `db/local/verify.sql` (guide step 5) | `PASS: Clinova access checks`, or the `ERROR` line | `PASS: Clinova access checks` |
| `npm run test:postgres` (guide step 6) | The `pass` and `fail` counts | 1 passed, 0 failed |

Run by the assistant on 2026-12-29, on your server, with your permission.

### AUTH-11: the November refusal tests, on PostgreSQL 18

These change permissions or stop the server. **Use a throwaway server, not `clinova_dev`.** They are the 15 checks from your November script. If you no longer have it, ask me to write one.

| Case | Must happen | Result |
|---|---|---|
| Normal setup | Ready; signed command works (2 checks) | ____ / 2 |
| Schema `USAGE` removed | Refused twice, then restored | ____ / 3 |
| `CREATEDB` added | Refused twice, then restored | ____ / 3 |
| `pg_monitor` membership added | Refused twice, then restored | ____ / 3 |
| Wrong password | API does not start | ____ / 1 |
| Database stopped | Not ready; API does not start; restored | ____ / 3 |

Also send the total, the exit code and the server version.

### INT-12: n8n failures (local)

On local n8n since the [2027-01-01 decision](../decisions/2027-01-01-local-n8n.md). Publishing a workflow or opening a tunnel is your decision each time. Close the tunnel afterwards.

| Case | Must happen | Result |
|---|---|---|
| Normal command | Expected reply in Telegram | Reported by you 2027-01-01: case created, one value staged, `check` answered. Draft workflow, not published |
| Wrong signing key in n8n | API refuses it. Reply says "Service unavailable" | Pass, 2027-01-01. n8n run 550 used another key and the API answered `service_unavailable`; run 552, with the real key again, created a case. Telegram reply text not pasted |
| API stopped | Same "Service unavailable" reply, no automatic retry | Pass, 2027-01-01. Run 556: connection refused, one attempt, reply sent. Run 557, after restart, created a case |
| Same update sent twice | Not applied twice | Pass, 2027-01-01. Run 554 created a case; run 555 sent the same signed request again and the API answered `service_unavailable` |

**All four done on 2027-01-01**, in the n8n editor, with the workflow unpublished. The run results were read from n8n's own data.

**Signing failure:** pass, 2027-01-01. In a temporary n8n 2.50.21 container, the same signing node with a missing credential stopped the workflow before the API step; with a working key it continued.

Do not send screenshots that show tokens, IDs or headers.

## D. Independent reviewer

Someone who did not write this work, to review Stage 1 and the revision 8 draft. I cannot do this.

Name or role: ____  Date expected: ____

## Not needed now

These are needed before real use, not before G2: the open parts of DEC-10 (drug records, audit, feedback, and the legal minimum after discharge), migrations for DEC-01 and DEC-02, and a second look at DEC-06.
