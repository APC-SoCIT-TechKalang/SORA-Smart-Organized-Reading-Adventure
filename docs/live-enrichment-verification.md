# Preview enrichment verification follow-up

## Confirmed findings

The shell contains no OpenRouter, Gemini, Supabase, or Vercel credentials. Browser inventory reported that the browser access host is unavailable and exposed no controllable browser tabs. Live authenticated Preview model responses, environment configuration and runtime logs could not be inspected. Successful Vercel builds do not verify that the model credentials work. No live token, cost, acceptance-rate or improvement claim is made here.

The 13 replay failures at `5b501d5` were nine invalid-checksum ISBNs (HTTP 400) and four valid ISBNs without a captured distributor record (HTTP 404). The publisher-only capture does not establish that other live sources lack these books. The invalid values were `9781632360563`, `9781632363118`, `9781632367299`, `9781632368439`, `9781642750663`, `9781626921486`, `9781506704354`, `9781506704361`, and `9781506732944`. The four source misses were `9781421587684`, `9781421598222`, `9781974709939`, and `9781421587189`. Correct invalid identifiers from the physical book instead of inventing corrected digits.

Among 159 successful fixture responses, 145 had at least one review reason. Reasons overlapped: age rating 132, genre 63, material type 46, volume 39, author 22, synopsis 1. The previous count of 145 missing ratings included the 13 unsuccessful inputs. A series name without a numbered volume accounts for some volume-review flags and is not itself proof of an extraction error.

The series-provider increase came from the new unknown-adaptation recovery path. It asked both sources even if neither returned a compatible candidate. Unknown material now queries Jikan first and asks AniList only when corroboration is possible. Known material retains parallel sources. The matched creator and adaptation requirements still apply.

The runtime previously returned insufficient detail to distinguish configured model attempts, cache hits, validator rejection, and unapplied suggestions. Authenticated responses now include `enrichment` diagnostics with status, configured model, provider, invocation flag, submitted/accepted/rejected counts, rejected counts by field, applied fields, review fields, source URLs and provider usage where available. They include no credentials. `accepted` means the validator allowed a suggestion. `appliedFields` means it changed metadata; an accepted value may equal an existing value or conflict with another suggestion. Compare these with the final `metadata` and frontend form.

Recheck already set `forceAi` and refreshed the cache. It did not request populated classifications. Recheck can now reconsider genres and themes unless protected by approved metadata. Genre requests accept any available story excerpt as input instead of being gated on an English trigger word before the model runs. The validator continues to require a supported sourced label. It remains conservative, and the new diagnostics will reveal specific rejection fields in a live run.

Bulk Add maps the returned author, aliases, genre, themes and synopsis into the queue. A confirmed state inconsistency existed after series recovery: removed review reasons did not update `metadataValidated`. These flags now agree. This fix does not establish a production frontend rendering result without an authenticated UI run.

## Replay against 5b501d5

Both versions were run through their real lookup handlers over the same 172 recorded publisher cases, with fixture staff access, other sources missing, and no model key. This is a regression measurement, not live provider or AI verification.

| Field | Filled before / after | Empty before / after |
| --- | ---: | ---: |
| Title | 159 / 159 | 13 / 13 |
| Author | 137 / 137 | 35 / 35 |
| Contributors | 89 / 89 | 83 / 83 |
| Original title | 0 / 0 | 172 / 172 |
| Romanized title | 0 / 0 | 172 / 172 |
| Alternative titles | 0 / 0 | 172 / 172 |
| Series | 125 / 125 | 47 / 47 |
| Volume | 86 / 86 | 86 / 86 |
| Publisher, imprint and date, each | 159 / 159 | 13 / 13 |
| Eligible material type | 113 / 113 | 59 / 59 |
| Physical/digital field | 159 / 159 | 13 / 13 |
| Binding | 136 / 136 | 36 / 36 |
| Age rating | 27 / 27 | 145 / 145 |
| Genres | 96 / 96 | 76 / 76 |
| Themes and demographic, each | 0 / 0 | 172 / 172 |
| Synopsis | 158 / 158 | 14 / 14 |
| Validated cover | 0 / 0 | 172 / 172 |

No image responses were captured, so the cover count is a fixture limitation. Live bibliographic accuracy, inferred-field confirmation and acceptance/rejection rates remain unmeasured. No AI fields were applied in this replay. Review-bearing responses stayed at 145 and successful responses at 159. AniList requests fell from 145 to 113 (22.1%). Jikan stayed at 145. Combined series requests fell from 290 to 258 (11.0%). Median local replay latency was 6 ms in each run, with p95 17 ms before and 16 ms after. These times exclude real network and model latency. The script's counters include fixture transport attempts and are not provider billable call counts.

## Exact live test procedure

1. Open the deployment for the latest `isbn-metadata-audit-preview` commit in Vercel, click **Visit**, and sign in to the Admin portal as a librarian. Confirm the deployed commit before testing.
2. In Book Management, open Bulk Add and paste a small set of real ISBNs from the printed collection. Include unrelated manga, light novels, a standalone, multiple volumes, an obscure book and a digital identifier. Start with 5–10 to avoid provider quotas. Do not press Register.
3. Open browser DevTools, then Network. Filter for `/api/catalog/lookup`. For each response inspect `enrichment.status`, `invoked`, `model`, `provider`, requested fields, submitted/accepted/rejected counts, applied fields and final metadata. `completed` with provider `OpenRouter` verifies a completed model request. `unconfigured`, `provider_error`, `busy`, `cache` and `shared` describe distinct paths. A skipped call does not verify credentials.
4. Compare the response values with the queue's edit fields. Click **Recheck incomplete books** and inspect its new request: `forceAi` must be true. Compare the final field values and review reasons. An exhausted source should stay empty rather than becoming an invented fact.
5. To export an automated comparison, open `scripts/verify-preview-enrichment.js`. In the Preview Console first set `window.SORA_TEST_ISBNS = ['ISBN_FROM_BOOK', 'ANOTHER_ISBN'];`, then paste the script. It compares AI disabled versus a fresh AI attempt for each input and downloads `sora-preview-enrichment-results.json`. It uses the current local staff session, exports no token, and performs lookup calls only. Keep the results for comparison. If the console blocks pasting, follow the browser's own DevTools instructions rather than disabling browser security.
6. For an independent accuracy check, compare each changed factual value to its cited publisher/edition page. Record correct, incorrect, or unverifiable. Classify every field as empty, filled automatically, or filled and awaiting confirmation. Do not treat field completeness or a valid quote as proof of semantic accuracy.
7. In Vercel Runtime Logs, filter the same Preview deployment by `/api/catalog/lookup`. `Catalog evidence AI` reports model/provider, timing, usage and rejected counts. `Catalog lookup measurement` reports upstream calls and total latency. Provider `usage.cost`, when returned, is the measured per-call cost. Otherwise use the exact selected model's OpenRouter billing record; no fixed price is assumed. Cache or shared responses do not represent a new billable call.

The JSON comparison uses up to two lookup calls per ISBN. Session expiry and provider throttling stop the script. Keep tests on Preview and use no inventory registration or database mutations. Actual live completeness improvements and cost savings require this authenticated run.
