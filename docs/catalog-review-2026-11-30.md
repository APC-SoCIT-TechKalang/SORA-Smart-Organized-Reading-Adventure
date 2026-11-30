# Catalog metadata review — 2026-11-30

Read-only review of all 25 rows visible in `sora_v2.books` through the configured public Supabase connection. **No production records were changed.** Proposals require librarian approval in Admin before saving.

| Book ID / ISBN | Current catalog value | Proposed correction | Evidence / status |
| --- | --- | --- | --- |
| 28 / 9781421598222 | `Boruto 3: Naruto next generations : My story`; series and volume empty | Series `Boruto: Naruto Next Generations`; volume `3`; retain edition ISBN and subtitle | VIZ lists Volume 3 in the series; [public library ISBN record](https://catalog.wake.gov/GroupedWork/9b0eeb50-e7dd-061c-be76-c370e9d644b0) matches this ISBN. Ready for librarian review. |
| 15 / 9781421587189 | `Black Clover Vol 1`; series `Black Clover`; volume empty | Volume `1` | Numbered title and [VIZ series listing](https://www.viz.com/black-clover). Ready for librarian review. |
| 16 / 9781421587196 | `Black Clover Vol 2`; series and volume empty | Series `Black Clover`; volume `2` | Numbered title, same recorded creator as book 15, and [VIZ series listing](https://www.viz.com/black-clover). Ready for librarian review. |
| 13 / 9781612622774 | `Fairy Tail, Volume 2`; series and volume present; creator `William Flanagan` | Review primary creator: `Hiro Mashima`; retain contributor credit separately if appropriate | [Kodansha edition record](https://kodansha.us/series/fairy-tail/volume-2/) matches ISBN and credits Hiro Mashima. Needs librarian review. |
| 6 / 9781569319017 | One Piece Volume 1 title; no series or volume; creator field contains editor/translator credits | Review series, volume, and primary creator against the physical edition | Current fields are inconsistent. Do not auto-correct until edition verified. |
| 7 / 9781974709939 | Chainsaw Man Volume 1; no series or volume; creator field contains translator/letterer credits | Review series, volume, and primary creator against the physical edition | Current fields are inconsistent. Do not auto-correct until edition verified. |
| 1, 5 | Numbered Naruto and Spy x Family titles; series and volume empty | Review series and volume against ISBN editions | Title alone is insufficient for an automatic database change. |
| 9 | `Dororo`; series present, volume empty | Leave volume empty unless edition proves a volume number | Could be a standalone or collected edition. |

All 25 visible rows have an ISBN and are classified as Manga; no duplicate ISBNs appeared in the visible set. Other single-volume records already have explicit series and volume metadata. The catalog schema has `series_name` text and `volume_number` integer, but no dedicated series ID. Admin Add, Bulk Add, and Edit can correct these fields without changing physical copies or reading records. For ambiguous editions, verify the physical book before saving.
