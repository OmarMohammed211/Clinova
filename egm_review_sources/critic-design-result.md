# Stage 7 — Independent design reviewer result

- Reviewer: `egm-design`; fresh foreground session `ses_e5368b6d0ffe5gdAFWUAM9SdGI`.
- Target: `D:/Clinova/docs/designs/phase-1.5-stage1-actor-assertion-postgres-foundation.md`.
- Active scope: 1–597; 598–822 read as implementation context.
- Standard: bundled `resources/document_standards/feature-spec-standard.md`.
- Result: **COMPLETE — revisions required**. Two Majors, one Nit.
- This is one completed reviewer result, not the synthesized Stage 7 report.

## Findings

### egm-design-1-1 — Major: Role validation does not enforce the declared object privileges

**Affected scope:** 350–377.

The proposed checks cover role attributes, memberships, ownership and CREATE/TEMP authority, but not unexpected application-object grants. For example, an accidental direct or `PUBLIC` grant of `TRUNCATE` on `clinical_audit_log` could pass the checklist despite the explicit prohibition. Its existing append-only trigger covers UPDATE/DELETE, not TRUNCATE (`supabase/migrations/20261031000200_clinical_database.sql:217–222`).

**Recommendation:** Define and enforce an effective application-object privilege policy, including forbidden TRUNCATE/DML and privileged function execution, accounting for `PUBLIC` and reachable `SET ROLE` authority. Add negative tests proving startup/readiness rejection of such grants. This is a gap in the proposed validation—not a claim that these grants currently exist.

### egm-design-1-2 — Major: Unauthenticated readiness can exhaust the shared database capacity

**Affected scope:** 377–395 and 439–466; unauthenticated access clarified at 649.

Each `/ready` request initiates a database transaction and role/catalog inspection using the pool shared with case requests. Connection limits and seven/eight-second deadlines bound individual operations, not aggregate requests or queued work. Unauthenticated traffic can therefore consume database resources and deny legitimate signed operations. Line 561 acknowledges that the pool is not a rate limiter, but supplies no admission safeguard.

**Recommendation:** Require enforceable monitoring-access restrictions or bounded request admission, and coalesce concurrent probes without accumulating unlimited waiters. Reject excess work generically before pool acquisition. Add burst/slow-database tests demonstrating bounded work, continued service capacity and recovery.

### egm-design-1-3 — Nit: Rejection attributions lack the required decision links

**Affected scope:** 502, 511, 534, 542, 549, 569, 575 and 591.

“Rejected by author” statements have no linked issue, discussion or PR, contrary to the standard's Alternatives Rule, lines 19–21. The approval record does not supply those links.

**Recommendation:** Link the relevant decision records or remove the personal attribution while retaining the concrete technical rationales.

## Read and search audit

- Fully read target 1–822; findings concern 1–597, with 598–822 treated as implementation context.
- Fully read bundled persona 1–63, standard 1–39, and reading list 1–47.
- All 47 manifest files fully read. Below, `entry:EOF` means inclusive coverage 1–EOF, using `D:/Clinova/egm_review_sources/reading-list.txt` numbering:

```text
1:18   2:36   3:23   4:63   5:149  6:9    7:7    8:111
9:27  10:234 11:136 12:235 13:5153 14:273 15:119 16:225
17:851 18:26 19:34 20:33 21:54 22:32 23:131 24:32
25:9 26:70 27:49 28:63 29:130 30:88 31:90 32:91
33:96 34:35 35:15 36:416 37:20 38:239 39:244 40:253
41:150 42:888 43:71 44:162 45:60 46:59 47:994
```

- Export clipping was recovered through companions 45–47; other omitted ranges were reread. No required read remains inaccessible or unfinished.
- Additional source reads: foundation migration 1–65 and clinical migration 1–328.
- Five `egm_code_search` calls: server authentication/body handling (10 matches), service readiness (6), workflow builders/headers/deduplication (8), migration grants/functions (15), and API readiness/admission (4). All returned `truncated:false`, `excludedEntries:0`; matching source locations were inspected.
- No files changed, code/tests executed, delegation performed, or earlier reviewer reports accessed. External evidence was limited to supplied snapshots.

Live signing and linked-cloud Supabase verification remain unverified as the specification states; review completion is not deployment approval.
