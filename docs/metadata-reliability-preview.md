# ISBN reliability: Preview verification

## Scope and evidence

This branch combines main's catalog/mobile/BON fixes with the existing evidence-grounded enrichment and staff diagnostics from `d98ecd3`. It adds publisher recovery, safe form reconciliation, rating protections, and shared display formatting. It does not apply migrations or write inventory. Production and Preview share Supabase: do not press registration buttons during lookup testing.

The 60 supplied ISBNs passed checksum validation. Exact-edition publisher/distributor pages were retrieved read-only and captured under ignored `outputs/metadata-reliability/`. The comparison uses baseline `e41d563` (main plus the earlier Preview work), identical captured responses, and the actual lookup handlers with fixture authentication and an empty fixture catalog. Uncaptured Google Books, Open Library, Internet Archive, AniList, Jikan and image requests return 404 in this replay. No Supabase connection or paid model is used by the replay.

**These are publisher-coverage and handler-replay measurements, not a new authenticated production or Preview benchmark.** They cannot be compared directly to the client's 40-book screenshot. The replay is intentionally conservative about unavailable providers and covers. ISBN identity checks establish edition matching; filled fields and Ready counts alone do not establish independent factual accuracy for every field.

## Findings by severity

### Critical

- `lib/age-rating.ts` previously rounded any numeric age >=16 into Older Teen, including 17+ and 18+. CSV import and form population could weaken restrictions. Normalization now accepts explicit supported categories only. Unsupported source ratings are carried through the form, queue, draft restoration and review actions; Mark All Reviewed cannot make those rows eligible. No mature-category schema or access-control migration was introduced.

### High

- Publisher recovery covered PRH Retail and Yen Press but no VIZ distributor adapter. The observed PRH VIZ requests returned 404. Simon & Schuster's `.com` endpoint returned 403, while its official `.net` exact-ISBN endpoint returned structured Book records. The new adapter reads the matching JSON-LD Book, resolves author URLs against named author links, and extracts bibliographic data. It never infers an author's name from a URL slug.
- VIZ's public series listings and product pages expose explicit edition ratings. Product discovery is bounded and requires the main ISBN-13 element to match. `/search` and `*/more` are disallowed by VIZ's robots policy and are not used by the adapter. Requests are spaced two seconds apart; shared series listing responses use the existing request cache/deduplication.
- Seven Seas' exact book pages expose print ISBNs, credits, material type and CSS-backed rating labels. Those fields were not read previously. Derived URL candidates are only discovery hints: no record is accepted without the page's print ISBN. Multiple creators under a combined role remain combined credits instead of being guessed into separate roles.
- The Internet Archive fallback previously ran only when every provider failed. It now also runs when no retrieved record supplies a title or author.
- Successful official publisher titles bypassed display normalization twice: `toFormMetadata()` returned the raw title and the route overwrote the normalized result again. Both paths now use the shared deterministic display formatter.
- Bulk recheck reconciliation replaced librarian edits and could downgrade a verified binding to generic Physical. The pure, tested queue merge now preserves explicitly edited fields, quantities, shelf/copy assignments and known bindings. Digital detection remains authoritative and blocking.
- Merged publisher recovery now retains its unmerged source records for evidence planning. A distributor genre or credit is not incorrectly cited as if it appeared on the VIZ page merely because VIZ supplied the primary edition record.

### Medium

- Missing synopsis was appended to review requirements despite being optional at registration. It remains recoverable and visible as missing metadata, but absence alone no longer blocks registration.
- `Other` was truthy, preventing a verified fallback material type from filling it. Exact-edition fallback binding and rating evidence could also be discarded by merging. These are now retained, and conflicting/unsupported ratings still require attention.
- A failed Yen sitemap load could be retried repeatedly across a batch. A one-minute transient cooldown now limits retries without treating the failure as permanent absence. Known non-Yen distributor records no longer wait for unrelated Yen discovery.
- Source genre categories included merchandising labels, generic Modern Fiction, themes and tropes. Generic noise is removed. Shared facet normalization separates supported thematic labels such as Military, School Life, Isekai and Video Game Related from story genres, preserving them in themes. Reader presentation and BON's server retrieval carry those themes; BON previously did not select or send the stored themes field to the model.
- Catalog enrichment now honors `CATALOG_OPENROUTER_MODEL`, then `OPENROUTER_MODEL`, then `openai/gpt-6-luna`. Credentials remain server-only.

### Remaining limitations

- Some exact VIZ product pages no longer expose the requested older ISBN; those ratings remain unverified. Related-edition ratings are not substituted.
- Kodansha's direct volume endpoint returned 403 here. PRH provided an explicit 16-and-up statement for four of the five tested Vinland collected editions. No original Japanese volume number was substituted for the English collected-edition number. A Silent Voice still lacks a usable explicit rating in the captured provider records; search-indexed publisher information is not silently installed as an exact-edition rating.
- Some Seven Seas rating categories (15+, 17+, Mature) cannot be represented exactly by the three current library categories. They are not rounded down. A mature-category schema/access policy needs separate approval and tests.
- The source evidence validators remain intentionally conservative about author romanization and synopsis paraphrases. A model cannot supply an unsupported romanized name or new plot details merely because it reports high confidence. Japanese titles/aliases still depend on verified series-source matches. Those sources are not part of this publisher-only capture.
- Existing stored catalog facets are not bulk rewritten. Administrator database-backed filter options may retain old source categories until a librarian approves corrections.
- The live source cohort covers the client's 60 editions across 11 series and four publisher families. Lesser-known standalone editions outside that cohort were not live-benchmarked; standalone, conflicting-source and malformed-input behavior also has synthetic regression coverage.

## Measured results

All counts below use the same 60 ISBNs. “Publisher fields” count returned values before cover-image verification. “Handler” results include the real review-field calculation with fixture auth and recorded publisher responses.

| Measurement | Baseline | Corrected |
|---|---:|---:|
| Publisher edition records found | 40 | 60 |
| Handler responses with metadata | 40 | 60 |
| Handler lookup failures in this replay | 20 | 0 |
| Handler records without review requirements | 15 | 33 |
| Handler records needing review | 25 | 27 |
| Total failed or review-required records | 45 | 27 |
| Missing required title | 20 | 0 |
| Missing required author | 20 | 0 |
| Missing required material type | 20 | 0 |
| Missing supported rating | 45 | 13 |
| Missing meaningful genres | 40 | 20 |

Review-required records can overlap reasons: the corrected replay has 13 rating and 20 genre requirements across 27 records. The baseline's 20 failed requests have no review array; excluding them would misleadingly imply that review workload increased.

| Publisher/form field | Baseline filled | Corrected filled |
|---|---:|---:|
| English title | 40 | 60 |
| Primary creator | 40 | 60 |
| Contributors | 25 | 30 |
| Series | 40 | 60 |
| Edition volume | 40 | 60 |
| Publisher / imprint / publication date | 40 each | 60 each |
| Material type | 40 | 60 |
| Physical format | 40 | 60 |
| Verified binding | 35 | 55 |
| Supported age rating | 15 | 47 |
| Story genres | 20 | 40 |
| Themes separated from source genres | 0 | 15 |
| Japanese / romanized / alternate titles | 0 each | 0 each |
| Demographic | 0 | 0 |
| Synopsis | 40 | 60 |
| Publisher cover URL | 40 | 60 |

The replay deliberately has no captured image responses, so all image-validation requests fail: these URL counts must not be described as successfully loaded covers.

Examples checked against the retrieved edition pages:

| ISBN | Before | Corrected result |
|---|---|---|
| 9781974710027 | No publisher record | Jujutsu Kaisen, Vol. 1; Gege Akutami; VIZ Teen Plus → 16; Fantasy |
| 9781421582696 | No publisher record | My Hero Academia, Vol. 1; Kohei Horikoshi; VIZ Teen → 13 |
| 9781648270680 | Material label in title; rating empty | Berserk of Gluttony, Vol. 1; Isshiki Ichika; explicit Seven Seas Teen → 13; genres still need recovery |
| 9781612624204 | Vinland Saga 1; rating empty | Vinland Saga, Vol. 1; Makoto Yukimura; explicit distributor 16-and-up → 16 |
| 9780316272247 | Overlord, Vol. 1 (light novel): The Undead King | Overlord, Vol. 1: The Undead King; creator, rating and subtitle preserved |
| 9781975303143 | Material label in title | 86--EIGHTY-SIX, Vol. 2: Run Through the Battlefront (Start); official subtitle preserved |

The 60-record factual cohort is in `tests/fixtures/metadata-publisher-cohort.json`. It is test data, not a runtime lookup table. No ISBN/title/author-specific recovery rules were added to production code.

## AI verification and costs

- OpenRouter's unauthenticated model catalog lists `openai/gpt-6-luna` and structured JSON support. This verifies public model metadata, **not** configured Vercel credentials or an authenticated completion.
- No local OpenRouter credential is available. No live Luna completion was performed. Live token usage, acceptance/rejection rates, cost and latency remain unmeasured.
- The browser connector reported its access host unavailable, and native Brave access was not approved. Authenticated form screenshots, mobile visual checks, deployed environment-variable checks and live Luna requests could not be completed. The acceptance steps below remain required.
- Automated tests mock model responses to verify supported extraction without a synopsis, evidence-reference rejection, model selection, fresh recheck behavior, deduplication and downstream field population. Mock success is not reported as live model success.
- Publisher retrieval does not depend on paid APIs. The initial capture made 131 fetch attempts across PRH, S&S, Seven Seas and Yen. The added VIZ pass made 24 HTTP requests (four shared series listings plus 20 edition pages). Later comparisons replay captured responses; those replay timings are not network benchmarks.
- Existing per-provider scheduling, transient retry handling, in-flight sharing and safe caches remain. AniList-derived model output is not retained across requests. A serverless instance's process cache is not a deployment-wide cache.

## UI and inventory safety

- Add Book and Bulk Add retain automatic evidence enrichment, Retry/Reset, recheck, scanning, multi-ISBN paste, loading skeletons and staff-only Preview export.
- Format/binding dropdowns are removed. Verified Paperback/Hardcover values remain in state and payloads. Unknown binding stays Physical and is not required. Digital ISBNs remain blocked in the UI and the existing database guard remains untouched.
- Selected-book rating assignment fills only empty ratings on explicitly selected new rows. Existing ratings, existing catalog records and unsupported source ratings are preserved. Individual unrated rows have an inline selector.
- Queue reconciliation is covered by tests for librarian edits, binding preservation, actual populated fields, mature-rating protection after draft restoration and digital rejection. Existing cancellation checks prevent removed ISBNs from returning when lookups finish.
- Shared title formatting is presentation-only for existing Reader and Admin listings. No update query rewrites stored titles. Meaningful subtitles, parentheticals and decimal display numbers remain; decimal database storage is unchanged.
- Existing approved library records remain protected by the lookup route's approved-field precedence. Migration 047/048, copy/barcode/session operations and permissions are not changed or executed by these tests.

## Reproduce safely

Verification completed locally: 116 Admin tests, 47 Reader tests, Admin/Reader TypeScript and production builds, changed-file Admin lint (zero errors; seven warnings), Reader lint (zero errors; 17 warnings), and Vercel's Reader function packaging/startup smoke check. The isolated PGlite archival regression passed authorization, atomic rejection, active-session protection, restore/checkout, availability and history/copy preservation. This does not reapply any migration to Supabase. Full Admin lint retains one pre-existing error in unchanged `BulkEditVolumes.tsx:44` and 38 warnings.

1. Capture baseline sources with `git archive` into an ignored directory. Supply an `isbns.json` array in the capture directory using the cohort fixture. Run `node --experimental-strip-types scripts/verify-metadata-reliability.mjs <capture-directory> <baseline-directory>`. This accesses only public publisher hosts and writes local captures.
2. Run `node scripts/replay-isbn-lookup.mjs <capture-directory> <baseline-directory>`. Authentication and Supabase are fixtures; no network or production writes occur. The output includes field completeness, required-field omissions, request counts and replay timings.
3. Run Admin/Reader `npm test`, TypeScript, lint and production builds. Admin has an existing full-lint error in unchanged `BulkEditVolumes.tsx:44` (`set-state-in-effect`); do not mistake it for a passing lint run. Targeted changed-file lint and builds are recorded separately.

## Authenticated Preview acceptance (still required)

1. Open the **Admin Preview deployment for this branch**, not the production domain, and sign in as a librarian. Preview and production share inventory: do not register test copies.
2. In Bulk Add paste mixed ISBNs from the cohort. Include one VIZ volume, one Yen light novel, one Seven Seas title and an unresolved rating case. Check the visible title, author, volume, material type, genres, themes and rating. Open row details to inspect all requirements.
3. Expand **AI enrichment diagnostics · Preview**. Record invoked/skipped, actual model, provider result, requested/applied fields, rejected suggestions and reasons, timing, tokens and provider-reported cost. “No eligible evidence task” is different from “unconfigured” or “provider_error.”
4. For a row with recoverable missing metadata, select **Recheck incomplete books**. A forced recheck bypasses the enrichment result cache. Verify that the diagnostic and visible form agree. Export the sanitized report; never export browser storage, cookies or credentials.
5. Manually edit a field, recheck, and confirm the edit remains. Remove a pending row and confirm it stays removed. Set a missing rating on selected rows and confirm other rows' verified ratings remain unchanged.
6. Repeat one lookup in Add Book. Confirm hidden binding is preserved by the source result, digital editions remain blocked, and optional fields do not become required merely because they are unavailable.
7. Do not merge into production until these live checks are complete. No registration, database migration, or production inventory write is needed to perform them.
