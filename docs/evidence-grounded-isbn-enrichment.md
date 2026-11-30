# Evidence-grounded ISBN enrichment

This release extends the publisher audit at `5966b65`. It keeps ISBN identity, physical registration, existing review controls and the database schema in place. Each lookup assembles edition evidence and independently matched series evidence, then asks Luna only for fields where a usable source exists and the field is missing or needs refinement.

| Change | Previous behavior | Preview behavior |
| --- | --- | --- |
| Enrichment eligibility | A long synopsis gated unrelated tasks, and Bulk Recheck used normal lookup settings. | Independent field tasks. Bulk Recheck refreshes the model cache for relevant tasks. Digital editions can be described while existing physical registration protections still apply. |
| Facts and aliases | Fixed model schema had unused rating and material fields and no alias or contributor output. | Every suggestion carries a field, evidence ID and supporting quote. Edition identity is checked before evidence is sent. Literal facts or canonical rating conversions must match the cited field. Conflicting factual source values stay unresolved. Publisher and approved catalog values take precedence. |
| Synopsis | Existing English prose could not be refined, and short foreign prose was skipped. | Extractive English cleanup uses complete source sentences in order. A broader language heuristic can flag short foreign text. Translation drafts and series overviews need staff review. Bulk Add uses series text for classification only. |
| Classifications | A single model confidence score could replace the genre list. | Each label needs its own evidence. Explicit labels can be normalized. Story-derived labels are restricted and marked for review. Shared genre normalization removes additional merchandising terms. |
| Series discovery and reuse | One search title and a known adaptation were required. Series fields were shared after the individual lookup returned. | Up to two distinct evidence-backed titles per provider. An unknown adaptation needs two sources agreeing on material and corroborating the edition creator. Validated series-only classifications from eligible evidence can be reused before an AI call. Unrelated works and edition-level fields have separate evidence. |
| API behavior | Fallback could be skipped when OpenRouter threw. | Optional Gemini handles HTTP, transport or malformed-response failures. The request cache stores validated results, and simultaneous identical requests share the same work. The runtime caps concurrent paid enrichment. Lookup logs count provider calls and latency, and AI logs record usage and cost when returned by the provider. |

## Before and after replay

`scripts/replay-isbn-lookup.mjs` runs both lookup handlers against the same 172 ISBN entries from the prior publisher capture. It uses a read-only staff fixture and recorded PRH/Yen HTML. Other network dependencies are fixture misses, and AI credentials are absent. The sample includes 97 manga, 16 light novels, other material as negative controls, multiple volumes, standalones, and three records marked digital. The two routes returned 159 successes, nine invalid ISBN responses, and four source misses. The replay does not exercise real authentication or submit registration.

| Publisher-backed result | Before | After |
| --- | ---: | ---: |
| Successful responses | 159 | 159 |
| Title, publisher, imprint, date, each | 159 | 159 |
| Author / contributor | 137 / 89 | 137 / 89 |
| Series / volume | 125 / 86 | 125 / 86 |
| Supported material type / recorded binding | 113 / 136 | 113 / 136 |
| Synopsis / genre / age rating | 158 / 96 / 27 | 158 / 96 / 27 |
| Original title, romanization, aliases, themes, demographic, each | 0 | 0 |
| Responses with a review field | 145 | 145 |
| Replay requests per series provider | 113 | 145 |
| Paid AI calls | 0 | 0 |

The replay confirms preservation of publisher-backed values in this corpus. It does not show a change in human review workload. Among all fixture inputs, 145 lacked a supported age rating, 76 lacked a genre, 59 lacked an eligible material type and 35 lacked an author. These counts include controls and overlap. Images were intentionally unavailable in the replay and no cover correctness score was calculated. The new discovery path attempts some previously unclassified works, causing extra series calls even though fixture endpoints return misses. Local median processing was approximately 9 ms before and 10 ms after. Fixture timings exclude real network, queue delays and model latency.

Targeted tests use controlled model responses to verify that a creator and alternate title can be accepted without a synopsis, an invented credit and genre are rejected, synopsis extraction cannot insert a new sentence, and conflicting or unsupported ratings cannot be set. They check unknown adaptations, same-series reuse versus unrelated works, and transport failure fallback. One repeat series scenario used one model request across two ISBN lookups and another request for unrelated work evidence. These tests measure rejection and reuse behavior with known inputs. They do not establish a production-wide incorrect metadata rate.

## Manual review and remaining verification

- A librarian still supplies missing or conflicting facts and reviews translations and inferred classifications. A human should compare ambiguous jackets to the actual edition. No supported source can guarantee complete metadata for every ISBN.
- Mature ratings need a separate product and schema decision. The database stores a numeric rating, but registration and display workflows use three bands. Supporting an explicit Mature band or a publisher rating plus a local access policy requires review of the database constraints, Admin selectors, imports and Reader restrictions together. This release leaves those workflows intact.
- The authenticated 50-plus ISBN run with live Luna and all series providers remains outstanding. No credentials were available in the workspace. Model latency, token cost, field accuracy and manual input rates need that run. Replay and mocked results cannot establish a live model cost or accuracy gain.
