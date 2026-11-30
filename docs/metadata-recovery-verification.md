# Manga and light novel metadata recovery

Release changes
- Public Penguin Random House distributor parsing, exact ISBN guard, explicit author/illustrator roles, format and edition cover.
- Bounded Yen Press fallback derived from existing edition title; accepts only a page displaying the requested ISBN. Retains publisher-specific creator roles and synopsis.
- Shared AniList/Jikan title and adaptation validation; original and romanized series aliases. Foreign-edition translation credits and assistants are excluded from series inheritance.
- Up to 20 same-series/same-material catalog peers can recover missing fields by consensus. Conflicting writers are not propagated. Reviewed/validated batch peers can recover missing shared fields without changing ISBN, volume, date, cover or synopsis.
- AI service extracted for direct live verification, version/model-aware cache, larger output budget after observing truncated JSON, safe token/cost logging, observable AI status. Reader model unchanged.
- Romanized titles now loaded and searched by Reader and passed to BON. Admin already searches original and romanized title fields.
- Loading skeletons and stable queue order retained.

Live verification
The final four requests used the actual shared ISBN, publisher, series and configured OpenRouter services. No database writes. Baseline is the raw Open Library ISBN adapter alone, not the previous full production pipeline. Eleven measured fields: title, creator, series, volume, material type, description, genres, themes, original title, romanized title, contributors. Populated fields measure completeness, not proof of every claim.

| ISBN | Edition | Baseline | Enriched | AI | Latency |
|---|---|---:|---:|---|---:|
|9781642751376|Classroom of the Elite 1, novel|3/11|11/11|success|7.5s|
|9781646092727|The Apothecary Diaries 1, novel|5/11|11/11|success|4.8s|
|9781646516544|Blue Lock 1, manga|4/11|11/11|success|4.9s|
|9781975301118|Slime 2, novel|3/11|11/11|success|9.1s|

Final four provider-reported AI costs total $0.0010482. Earlier diagnostic requests cost extra and are not included in that subtotal. Source inspection confirmed Slime 2 author Fuse, artist Mitz Vah, translator Kevin Gifford and novel format. An initial AI batch exposed incomplete JSON at a 700-token output limit; 1400 tokens resolved that in the final four checks. Subsequent pure regression tests removed imported foreign translator credits.

Limits
- No guarantee for every ISBN, publisher or future release. Provider outages retain manual review and retries; Jikan timed out during this run while AniList worked.
- Existing original_title and romanized_title support saved alternate names. Arbitrary extra abbreviations/synonym lists have no dedicated persistent column in the current schema and are not falsely written into those canonical fields.
- Current registration SQL requires first and last author names; mononym writers such as Fuse still require a database validation change before correct single-name registration. Do not duplicate or invent a surname. Metadata recovery itself returns the correct mononym.
- No authenticated production HTTP endpoint, staff browser/mobile workflow or database registration was exercised. Shared live enrichment and public providers were tested directly. Inventory and reader records were not changed.
- No migration required for the implemented source changes. Existing production records are not automatically rewritten.
