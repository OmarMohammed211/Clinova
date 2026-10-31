# RxNorm normalization service

`src/integrations/rxnorm-service.js` is a reusable Node.js service. It is **not connected** to Telegram, n8n, the HTTP server, Supabase, or any clinical lookup yet. It is not clinically validated. Never submit patient names, identifiers or case text as drug queries; drug names are transmitted to RxNorm and are held briefly in process memory.

## How it works

- An active-scope exact term lookup (`search=0`) runs first. A unique supported exact concept can be normalized at the level actually identified. Exact lexical matching is not proof that it is the patient's intended drug, strength or formulation.
- If no exact match exists, active-scope approximate matching returns candidates for pharmacist clarification. It never automatically selects a candidate, even if only one is returned. RxNorm's raw score and rank are provided for context; they are **not probabilities** and must not be used as a clinical confidence threshold. Multiple exact matches also remain ambiguous.
- Candidate details use RxNorm's active `properties` endpoint, including names even when approximate-match atoms omit names. More than 30 returned distinct candidates are truncated and flagged. RxNorm itself may return only part of an approximate match set; approximate candidate lists are marked potentially incomplete. If the right choice is absent, request a more specific name or consult an approved source.
- `IN` represents an ingredient; `MIN` represents multiple ingredients; `SCD` represents a generic clinical product; `SBD` represents a branded product. Brand-name (`BN`) matches map to `IN` or `MIN` only when the ingredient relationship is unambiguous. Conflicting brand relationships require clarification; related branded-product candidates are returned where available. A brand name alone does not establish a formulation, strength or route.
- An `SBD` maps to an `SCD` only if exactly one generic product has a direct `tradename_of` relationship and their ingredient sets agree. Conflicting dose forms also block mapping. The original SBD identity remains in `matched_concept`. Combinations retain every returned ingredient; incomplete or conflicting mappings fail closed.
- A product's `dosage_form` comes from an unambiguous related RxNorm DF. `route` is populated only for a small exact whitelist of explicitly route-bearing DF names; other forms return null. `Injection` does not automatically mean IV. An ingredient or brand-family concept does not establish a product route.
- Unsupported term types, incomplete relationships or conflicting mappings are `ambiguous`; unavailable/invalid upstream responses are `api_error`; no match is `not_found`. Never use those statuses for a clinical lookup without resolving the issue.

The requested numeric `confidence` is a lexical indicator, **not a calibrated probability or clinical confidence**: `1` means a unique exact match; `0` means unknown/unscored, including an explicitly selected approximate candidate. `pharmacist_selected_candidate` records a caller's explicit selection; the module cannot authenticate the caller. `clinical_identity_confirmed` remains false. A future review UI must authenticate the pharmacist, capture actual confirmation and independently verify the intended product, formulation, strength and route. `all_names_normalized` is only a name-resolution summary, not permission to make a recommendation or a product-specific lookup.

## Example

```js
import { createRxNormService } from './src/integrations/rxnorm-service.js';
const rxnorm = createRxNormService();
const list = await rxnorm.normalizeMedicationList({
  target_drug: 'example drug name',
  current_medications: ['another drug name'],
});
// Present any `ambiguous` result's `candidates` (name, RxCUI, term type)
// to an authenticated pharmacist. Do not select automatically.
// After the pharmacist explicitly selects one of the presented candidates:
// const resolved = await rxnorm.confirmCandidate(originalInput, selectedRxcui, true);
```

`normalize(name)` handles one name, `normalizeBatch(names)` handles up to 50 names, and `normalizeMedicationList` includes the target in that 50-name limit. Inputs are validated; invalid input throws `TypeError`. Original input is preserved, and outputs contain source information and the oldest retrieval timestamp used, including cached data. `confirmCandidate` revalidates the candidate against a current/cached lookup; callers must not pass `true` until an authenticated pharmacist actually confirms. If a candidate is unavailable or mappings remain ambiguous, request clarification instead.

The old `findDrugCandidates` export in `src/integrations/rxnorm.js` remains available for compatibility; it is only a candidate search and is not the normalization service.

## Operational safeguards

Each request has a configurable timeout; retries are bounded and limited to network failures, timeouts, HTTP 429 and 5xx. Invalid API payloads and other HTTP errors are not retried. Validated successful responses are cached in memory for five minutes by default, bounded to 200 entries; errors are not cached. `clearCache()` removes cached responses. Caches and retry settings are configurable at service construction. Do not log query URLs, input strings, tokens or patient data. Configure upstream rate limits and privacy safeguards before deployment.

Unit tests mock the network and include synthetic response variations; they are not a substitute for testing against current RxNorm data or clinician validation. RxNorm's coverage and relationships can change. RxNorm documentation: [exact lookup](https://lhncbc.nlm.nih.gov/RxNav/APIs/api-RxNorm.findRxcuiByString.html), [approximate matching](https://lhncbc.nlm.nih.gov/RxNav/APIs/api-RxNorm.getApproximateMatch.html), [concept properties](https://lhncbc.nlm.nih.gov/RxNav/APIs/api-RxNorm.getRxConceptProperties.html), and [related concepts](https://lhncbc.nlm.nih.gov/RxNav/APIs/api-RxNorm.getRelatedByType.html).
