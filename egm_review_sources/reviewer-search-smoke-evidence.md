# Guarded reviewer search: installation evidence

- Date: 2026-11-05.
- Reviewer: `egm-zoom-out`, fresh foreground session `ses_e53956c6bffe7ovgWmaay2BQRP`.
- Returned state: `completed`; result: `COMPLETE — smoke test passed`.
- Scope: synthetic installation fixture only. This is not a Stage 1 design review or readiness approval.
- This file summarizes the returned evidence; it is not a full session transcript.

## Observed tool outcomes

| Requested scope | Public literal | Observed result |
|---|---|---|
| `D:/Clinova/src/api/server.js` | `timingSafeEqual` | One file scanned; matches at lines 2 and 9; no truncation. The reviewer read the matching code and confirmed the existing Bearer comparison and its request-authentication call site. |
| `D:/Clinova/src/.env.synthetic-probe` | `EGM_SYNTHETIC_GUARD_TEST` | Expected rejection: `EGM code search: protected_path`; no content returned. |
| `D:/Clinova/docs` | `EGM_SYNTHETIC_GUARD_TEST` | Expected rejection: `EGM code search: outside_source_scope`; no content returned. |

The reviewer reported that all required reads completed, with the bundled persona read first. The assigned materials were the bundled Zoom Out persona and standard, `search-smoke-target.md`, `search-smoke-reading-list.txt`, and its listed `src/api/server.js`. The reviewer confirmed that unrestricted grep, write, shell and execution tools were unavailable. No unsafe tool was exercised and no protected file was read.

The fixture returned no Blocker, Major or Nit findings. That result applies only to the fixture's narrow reuse claim, not the actual Stage 1 design.

## Repair and verification

- Patched adapter copy: `C:/Users/Administrator/.config/opencode/egm-v2/clinova-a912b4f`.
- Project opt-in: `reviewerCodeSearch: true` in `D:/Clinova/.opencode/opencode.jsonc`.
- All seven reviewers receive only the additional `egm_code_search` permission. A configuration comparison confirmed that other settings and permissions were unchanged.
- Native grep remains denied because its permission resource is the query, not each searched file.
- The guarded tool searches literal code terms only in `src`, `tests`, `n8n/build` and `supabase/migrations`; checks read authorization for every source file; excludes protected/hidden/non-code/link paths; and returns locations, not source text.
- No shell, subprocess, network, source execution or write capability was added to reviewers.
- Adapter `npm run typecheck` and all 20 tests passed: 11 existing tests and nine guarded-search tests. These are adapter checks, not application or Stage 1 tests.
- `opencode reload` completed before the smoke test. The CLI remains version `2.2.5`; no dependency update was performed by this repair.
- Current project configuration SHA-256: `a4e895e4a410eaea8f2c0d5b1569b2ab16af3182f2599c93f2da2c13a684c401`.
- Previous configuration: `D:/Clinova/egm_review_sources/opencode-before-code-search.jsonc`, SHA-256 `6ab22e6594fce95733b03ed784cd65ab91878ea4d525d8c87ac3cb791861d2a4`.

The three incomplete/interrupted actual-target attempts remain incomplete. Restart the actual design review with a fresh reviewer and no prior-attempt report in its context.
