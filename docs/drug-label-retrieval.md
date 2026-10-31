# OpenFDA and DailyMed label discovery

The retrieval layer (`src/integrations/labels/`) is not connected to n8n, Telegram, AI structuring or the database. It returns **unverified candidate labels only**, never a recommendation or an automatically selected product. It is not clinically validated.

`createDrugLabelService().search(normalizedDrug, { requestedRoute })` requires a normalized RxNorm result. It searches openFDA by RxCUI, then by generic name if there are no matches. `status: ambiguous`, `not_found` and `api_error` RxNorm identities are rejected. Route conflicts with a product's normalized route are rejected. FDA candidates with explicit requested-route metadata are listed first; missing metadata is `unknown`, and mismatches are retained as such. A matching route is **not proof** of formulation, manufacturer, strength or patient applicability. Always review the exact product and original source before use. If FDA has no results, is unavailable, or all candidates contradict the requested route, DailyMed search is attempted. Passing `includeDailyMed: true` retrieves both. There is no automatic source preference or assertion that a source is exhaustive.

For FDA, original label JSON, exact text and table strings are retained alongside selected section views. Missing fields are `not_returned`, not a claim that information is clinically absent. Returned IDs, effective date, dataset update date and retrieval time are preserved when supplied. DailyMed returns distinct SPL set IDs, versions, published dates and raw metadata. The list is paginated; `dailyMedPage` retrieves an explicit page and `truncated` identifies incomplete results. `findDailyMedBySetId` connects records **only by explicit set ID**; `getDailyMedXml` retrieves current SPL XML for that ID as raw, unparsed text. Never load external entities or render untrusted HTML/XML without a separate secure parser. Returned timestamps are retrieval timestamps, including cache hits, not a guarantee the label is the latest from every source.

```js
import { createDrugLabelService } from './src/integrations/labels/service.js';
const labels = createDrugLabelService();
// rxnormResult must come from the normalization service and be status "normalized".
const results = await labels.search(rxnormResult, { requestedRoute: 'IV', includeDailyMed: true });
// Review candidates; results.selected_label is always null. Do not derive dosing,
// preparation, stability or compatibility from unreviewed or unrelated labels.
```

An optional `OPENFDA_API_KEY` may be passed through `openFDAOptions` or supplied in the environment. Never log URL query strings or export keys. Requests are constrained to the official HTTPS hosts, deny redirects, are size-limited, have timeouts and bounded retry for transient failures, and cache successful results in bounded process memory. `clearCache()` clears it. No patient identifiers should be included in search terms. Do not render raw tables directly into Telegram/HTML. The service preserves them for subsequent secure review.

`no_results`, `unavailable`, and missing fields are distinct; none means "proven absent". Where a search page is truncated, the candidate set is incomplete. Source records may differ and must stay separate, with no automatic conflict resolution. XML download failures, including 404, are errors, not proof a label does not exist. Tests use mocked network responses; live endpoint compatibility and local policy still require verification.
