# Session report, 2026-12-29

Everything done in this session, on branch `arena/c724e3ea-clinova`, starting from commit `1980817`. All work is local: nothing was pushed, deployed or run on the operator's own PostgreSQL server. Synthetic data only; clinical recommendations stay disabled.

## Summary

1. Reviewed the whole project and listed the skills to use.
2. Carried out Phase 0 (read-only audit) of the [master plan](../CLINOVA_Master_Rebuild_Plan.md).
3. Recorded the approved baseline and corrected outdated wording.
4. Designed, built and tested a move from Supabase to local PostgreSQL managed with pgAdmin.
5. Had the result independently reviewed and answered every finding.

## 1. Project review and Phase 0 audit

- The Stage 1 code is intact: `src`, `tests` and `supabase` had not changed since the accepted commit `e9bc684`. No rewrite is needed.
- 10 of 12 recorded file hashes matched; the other two differences were explained. The Stage 2 design and matrix match their frozen hashes.
- A pattern scan of Git history found no project secrets. A pattern scan can miss unusual formats.
- The code matches review findings C-01 (protected `/ready`) and C-02 (privilege checks), apart from the documented gap for Supabase-internal schemas.
- The master plan described Stage 2 as an unapproved draft. The repository records it as approved and frozen, with no confirmation token.

Details and open items are in [CURRENT_STATE.md](CURRENT_STATE.md).

## 2. Decisions by the operator

| Decision | Chosen | Not chosen |
|---|---|---|
| Stage 2 design | Keep revision 7 as frozen, without a confirmation token | Reopen the design |
| Database | Local PostgreSQL for now | Stay on Supabase |
| Scope of the move | Safety API and clinical tables | API only; install PostgreSQL 17 |
| Who is acting | One database login per person | One shared app login |

The reasoning is in the [decision record](../decisions/2026-12-29-local-postgresql.md) and the [design](../superpowers/specs/2026-12-29-local-postgresql-design.md).

## 3. What was built

- **Setup:** one SQL file for a new `clinova_dev` database. It finishes completely or changes nothing, and refuses other databases, second runs and unsafe existing roles.
- **Identity:** PostgreSQL verifies each person's own login. Settings and role switches cannot change who is acting.
- **Original migrations:** used unchanged, except that the unused `pgvector` line is left out.
- **Access check:** compares every access rule with the ones setup recorded, tests real approval attempts, then undoes its test data.
- **Safety API:** no code change. Its login has no access to any table.

### Files

| File | Change |
|---|---|
| `db/local/bootstrap.sql`, `baseline.sql`, `build.mjs` | New: sources for the setup file |
| `db/local/setup.sql` | New, generated: run this in pgAdmin |
| `db/local/verify.sql` | New: access check |
| `tests/database/local-setup.test.js` | New: 5 tests |
| `docs/local-postgresql.md` | New: step-by-step guide |
| `docs/decisions/2026-12-29-local-postgresql.md` | New: decision record |
| `docs/superpowers/specs/2026-12-29-local-postgresql-design.md` | New: design |
| `docs/project/CURRENT_STATE.md` | New: baseline, evidence and open items |
| `docs/project/SESSION_REPORT_2026-12-29.md` | New: this report |
| `README.md`, `docs/phase1.5-stage1-verification.md` | Corrected outdated Stage 1 status wording |
| `README.md`, `.env.example`, `docs/database.md`, `docs/supabase-setup.md`, `docs/phase1.5-stage1-runbook.md` | Point to the local PostgreSQL setup |

`src/`, `supabase/`, `package.json` and the n8n files were not changed.

### Commits (local)

| Commit | Content |
|---|---|
| `e5c68aa` | Stage 1 verification wording |
| `9abcd7c` | Local PostgreSQL setup, tests and documents |
| The commit that adds this file | Session report |

The operator's `docs/CLINOVA_Master_Rebuild_Plan.md` is still untracked.

## 4. Evidence

| Check | Result | What it does not prove |
|---|---|---|
| `npm test` at the start | 185 passed, 0 failed | Live services |
| `npm test` at the end | 190 passed, 0 failed, 0 skipped | Live services |
| n8n snippet harness, compile check, workflow validation | 28 passed; 43 compile; pass | Running inside n8n |
| Guide's setup, add-a-person and check steps from an empty database | Pass on a disposable PostgreSQL 18.6 | The operator's server or the pgAdmin screens |
| `npm run test:postgres` on that server | 1 passed, 0 failed | Cloud, case persistence |
| Real password logins on that server | Pharmacist approved; administrator, API login and disabled user refused | The operator's server |

The disposable server was stopped and deleted afterwards. The November negative database cases were not repeated on version 18. The password prompts in the guide need a real console and were not tried.

## 5. Independent review

One reviewer (the same AI model, starting fresh) found 3 major, 4 minor and 1 small issue.

| Finding | Outcome |
|---|---|
| The access check passed with some rules switched off | Fixed: every rule is now compared; the reported cases are tests |
| Guide had the password prompts in the wrong order | Fixed |
| Guide wrongly said administrators cannot approve | Fixed: they can give themselves the pharmacist role |
| Capital letters in a login name failed silently | Fixed: refused with an error |
| Adding a person after a second setup failed | Guide explains what to do |
| Administrators see only IDs, not names | Guide gives a query |
| Guide did not say existing Supabase data is not copied | Fixed |
| Stage 1 wording edits seemed unrelated | No change: approved earlier in the session |

The fixes were tested, but the reviewer did not look a second time.

## 6. What is left

**For the operator, following the [guide](../local-postgresql.md)**
1. Create `clinova_dev` and run `db/local/setup.sql`.
2. Set the `clinova_runtime` password and add each person.
3. Run `db/local/verify.sql` and look for `PASS: Clinova access checks`.
4. Run the live database test and share only the pass/fail lines, never a password.

**Decisions to make**
- Should administrators be able to give themselves the pharmacist role, and pharmacists approve their own drafts? Both are allowed by the original rules.
- Sign a small Stage 2 revision naming local PostgreSQL 18 as the test environment, before gate G2.

**Next phases:** the Phase 1 safety contract, then Phase 2 traceability. The n8n Cloud preflight is required before gate G4.

**Known risks**
- Cases and replay history are still in memory and are lost on restart.
- The `postgres` login bypasses every rule.
- This checkout is still linked to a Supabase cloud project, so check the target before running any Supabase command.
- Local backups are the operator's responsibility.
