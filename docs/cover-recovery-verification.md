# Cover recovery verification

Public-source test, 2026-11-30. No production books were registered, restored, or modified. Run `node --experimental-strip-types scripts/check-cover-recovery.mjs` from the repository root to repeat.

| Edition | ISBN | Exact-ISBN metadata | Dimension-validated cover candidates |
| --- | --- | --- | --- |
| Blue Lock 1 | 9781646516544 | Yes | 3 |
| Blue Lock 2 | 9781646516551 | Yes | 3 |
| Blue Lock 3 | 9781646516568 | Yes | 1 |
| Blue Lock 4 | 9781646516575 | Yes | 3 |
| Blue Lock 5 | 9781646516629 | Yes | 3 |
| Sword Art Online 1: Aincrad | 9780316371247 | Yes | 3 |
| Re:Zero 1 | 9780316315302 | Yes | 3 |

Metadata retrieval: 7/7. At least one cover candidate: 7/7. Counts are URLs, not distinct artwork; ID/ISBN endpoints can return the same image. This is a live provider-level test, not a browser or authenticated end-to-end test. Image dimensions and ISBN associations do not prove the artwork is correct. Librarians must review the image against the physical edition.

Sources: existing Supabase records, Google Books exact-ISBN records, Open Library exact editions, the documented [PRH ISBN image endpoint](https://developer.penguinrandomhouse.com/docs/read/enhanced_prh_api/concepts/Images), and Internet Archive search followed by exact-ISBN metadata verification. [Internet Archive metadata API](https://archive.org/developers/metadata.html). Blue Lock 5 print ISBN is confirmed by [Kodansha](https://kodansha.us/series/blue-lock/volume-5/). Publisher sites returning access restrictions are not bypassed. Third-party scraping proxies are not used.

Provider HTTP responses are cached in memory only; ISBN checks still run before metadata is accepted. Success expires after one hour, not-found responses after one minute. HTTP 429 establishes a short provider cooldown and is not permanently cached. Simultaneous identical requests share one fetch. Providers are paced per hostname with one retry for 502/503/504. These controls are per server instance, not distributed quotas. Valid cover checks expire after one hour, decoded invalid images after 30 seconds; transport failures are not cached.

Find Cover uses the staff-authorized lookup route without AI enrichment. Bulk Retry Missing Covers processes three books at a time and preserves existing metadata. Manual URL entry and authorized uploads remain available. No schema migration or model change is required. Unsupported image formats with unreadable dimensions are rejected conservatively. Visual browser verification remains outstanding.
