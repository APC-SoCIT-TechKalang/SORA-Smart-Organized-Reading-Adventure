# ISBN lookup and enrichment audit

SORA cannot guarantee complete metadata for every manga or light novel ISBN. Coverage depends on a source publishing the exact edition, the source returning it within its quota, and the edition exposing the relevant fields. A valid checksum establishes the identifier's syntax. It does not establish that a provider has an edition record.

## Where each field comes from

| Source | Role and coverage limits |
| --- | --- |
| Library catalog | Identifies existing and archived editions before registration. Verified peers can supply stable series fields when the series name, material type and creator evidence agree. Publisher, date, cover, rating and volume remain edition specific. Bulk Add can reuse verified evidence for later queue entries. |
| Penguin Random House Retail and Yen Press | Exact edition title, credited creators, imprint, release date, binding, cover candidates, and published rating where present. Main PRH detail must match the requested ISBN. Yen's sitemap locates edition pages, and the matching print or digital panel supplies edition facts. Both rely on publisher HTML. |
| Google Books | ISBN search with identifier verification. Coverage and results vary by quota and edition. API credentials improve attribution and quota management. Google maturity classifications do not map to SORA's age bands. [Google Books API](https://developers.google.com/books/docs/v1/using) |
| Open Library | Looks up the edition and its linked creators and synopsis. Search can return a work that includes several editions, including results with an empty nested edition list. The fallback checks at most two linked edition records and requires their own ISBN to match. A work's first release date, cover and title do not establish facts for its printings. [Search API](https://openlibrary.org/dev/docs/api/search) |
| AniList and Jikan | Title and adaptation match for series aliases, original and romanized names, creators, story genres, themes and demographics. They cannot establish ISBN binding, imprint, date, rating, edition cover or translation credits. Ambiguous titles and unknown adaptations remain conservative. Manual title search is a separate flow. [AniList terms](https://docs.anilist.co/guide/terms-of-use), [Jikan API](https://docs.api.jikan.moe/) |
| Internet Archive | Searches for an ISBN and checks the item record's ISBN. An item can provide a cover candidate and sparse metadata. Item records vary by uploader and are less authoritative than publisher records. [Item metadata API](https://archive.org/developers/md-read.html) |
| OpenRouter and optional Gemini | Luna is the default. AI normalizes a sourced premise and suggests classifications or selects allowed verified display values. Gemini is an opt-in fallback when configured. Edition facts and ratings are not inferred from AI confidence. Bulk Add can request genre suggestions from a supplied synopsis when providers lack genres. |

PRH lists related ISBNs on its pages. Treating any `data-isbn` as the current edition could assign another edition's metadata. PRH also places series, genre and imprint data in dedicated elements. Yen places its work genre labels before its format panels. Reading those labels only inside an ISBN panel missed public data. The adapters now use those documented page structures, preserve creator roles, and keep format-specific fields tied to the requested ISBN.

The required age selector supports Everyone, Teen and Older Teen. The lookup accepts explicit supported publisher labels. A missing, ambiguous or unsupported label remains a staff decision. Mature and adult labels cannot be represented faithfully by the three available values. VIZ publishes edition-level ratings and imprint data, but SORA has no licensed programmatic VIZ lookup. The [VIZ rating guide](https://www.viz.com/ratings) and [example VIZ edition](https://www.viz.com/manga-books/manga/haikyu-volume-3/product/4894) are useful for manual verification.

## Performance and provider policy

- Bulk Add uses three lookup workers. The server limits staff requests per runtime, deduplicates matching upstream requests, spaces requests per provider and bounds retries. Open Library defaults to one request per second and uses a real configured `CATALOG_PROVIDER_CONTACT` for identified requests. Its published limits and intended uses govern production traffic. [Open Library API rules](https://openlibrary.org/developers/api)
- Publisher index entries are cached by the server. Public provider responses use a bounded in-memory cache, and cover probes have a separate short cache. AniList response caching is disabled on the title and enrichment paths. Its restrictions on storage and commercial use should be reviewed before persisting its data at scale. [AniList terms](https://docs.anilist.co/guide/terms-of-use)
- Identical in-flight AI requests now share one call. The cache distinguishes edition evidence and model. The tool call and optional JSON retry share a 20-second deadline. Rate controls and most caches remain per process, so a multi-instance deployment can exceed a publisher's aggregate quota. An upstream quota or layout change can still reduce coverage.
- Cover URL probes verify a plausible image, not the jacket's edition by visual comparison. Missing or mismatched jackets require a librarian to compare them to the printed copy.

## Sources worth evaluating next

NDL Search has an ISBN field and open Japanese bibliographic datasets. It is a candidate for Japanese editions, especially original titles, Japanese credits, publisher and dates. It will not establish English-edition facts, Western publisher content ratings or cover rights. Validate the specific collection's terms and test exact Japanese volumes separately. [NDL Search API terms](https://ndlsearch.ndl.go.jp/en/help/api), [NDL open datasets](https://www.ndl.go.jp/en/dlib/standards/opendataset)

For English editions, authorized publisher feeds or distributor ONIX exports would supply more reliable contributors, bindings and imprints than scraping arbitrary storefronts. VIZ and publishers outside PRH/Yen coverage are the clearest gaps. Secure permission and measure overlap before adding another automated source. A paid aggregator may reduce gaps but should be evaluated against a representative cohort first.

## Measurement scope

The publisher benchmark compares the deployed code baseline `143dc18` with this revision against the same live publisher pages captured once. It measures recognized exact editions, populated adapter fields, explicit publisher age-label agreement, and fields that would still need review if no other source filled them. It does not count a populated field as independently verified. Publisher page fetch times and local parser times are separate measurements. No OpenRouter or Gemini calls are made in this benchmark.

Use `scripts/audit-isbn-publisher-cohort.mjs` with a capture directory containing the Yen sitemap and PRH category page. Extract `apps/admin-dashboard/app/api/catalog/lookup`, `apps/admin-dashboard/lib/catalog-provider-fetch.ts`, `apps/admin-dashboard/lib/catalog-title.ts` and `shared` from baseline `143dc18` into a separate directory. Then run the script with Node 22, `--experimental-strip-types`, the capture directory, the baseline directory and `collect`. Omit `collect` to replay the same capture. The report includes statuses, timing, and field data by ISBN. Raw publisher pages stay outside the repository.

## Results from 172 public ISBN attempts

The sample included 29 Yen pages and 143 distributor requests. It covered unrelated works, consecutive volumes, standalone works, light novels, and imprints including Kodansha Comics, Vertical Comics, Seven Seas, Airship, Square Enix Manga, Dark Horse Manga, TOKYOPOP, Yen Press and Yen On. The distributor browse page also surfaced Western comics and ancillary products, which served as negative controls. This convenience sample favors sources SORA already integrates and does not estimate international catalog coverage.

| Measure | Baseline | Preview revision |
| --- | ---: | ---: |
| Exact publisher records accepted | 159/172 | 159/172 |
| Title / publisher / date / cover candidate, each | 159/172 | 159/172 |
| Creator | 137/172 | 137/172 |
| Contributors | 89/172 | 89/172 |
| Series | 86/172 | 125/172 |
| Volume | 86/172 | 86/172 |
| Story genres | 28/172 | 96/172 |
| Synopsis | 158/172 | 158/172 |
| Imprint | 29/172 | 159/172 |
| Binding | 136/172 | 136/172 |
| Any populated material label | 117/172 | 121/172 |
| Manga or light novel label | 117/172 | 113/172 |
| Supported age rating | 27/172 | 27/172 |
| Agreement with unambiguous publisher rating labels | 26/26 | 26/26 |
| Japanese title / romanization / aliases / themes, each | 0/172 | 0/172 |

Thirteen distributor requests returned HTTP 404. These are publisher adapter misses and can still succeed through other providers. Raw pages were fetched once, at a median of 2.60 seconds and p95 of 4.22 seconds per attempt. The replay parsed the pages in roughly 3 ms per record at the median. It used 172 public edition requests, plus discovery inputs, and zero paid model calls. Neither timing figure is an authenticated endpoint latency measurement.

The benchmark found 68 fewer missing genre fields, but publisher-only readiness did not rise. In each version 16 records had all five measured registration fields: title, creator, story genre, supported material type and age rating. In the updated run, 145 attempts lacked a usable rating, 35 lacked a creator, 76 lacked a story genre, and 59 lacked a supported manga or light novel type. These counts overlap. Some blanks are appropriate, particularly on negative controls. Neither provider offered Japanese or romanized titles, alternate titles, or themes in the captured adapter fields. Those require separate series evidence or manual entry.

Accuracy spot checks confirmed PRH's *Blue Lock 1* series label, creator and Sports genre, and Yen's *Higehiro* older-teen rating, creator, and light novel format. The distributor's Marvel role-playing rulebook was kept out of Manga despite listing a manga shopping category. The PRH lookup for *Haikyu!!*, Vol. 3 had no record even though the VIZ edition publishes its exact ISBN, imprint and Teen rating. These adjudicated fields and age-label agreement are narrower than an independent accuracy score for all fields. Cover candidates were counted as present and were not visually checked across all 159 editions.

Authenticated Preview timing, actual staff review rates, provider call totals on the full route, and OpenRouter token cost could not be measured from the public publisher replay. Those require a librarian session and configured provider credentials in Preview. The release makes no database schema changes.
