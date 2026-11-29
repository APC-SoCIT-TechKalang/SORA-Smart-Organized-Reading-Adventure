# BON catalog metadata review

Read-only review of the live `sora_v2.books` catalog on 29 November 2026. These are proposed librarian corrections, not database updates. ISBN identifies the physical edition; retain edition-specific credits in `contributors` while recording the principal creator in the linked `authors` record.

| Book ID | ISBN | Current creator field | Publisher evidence | Proposed review |
| --- | --- | --- | --- | --- |
| 7 | 9781974709939 | Amanda Haley (Translator), Sabrina Heep (Letterer) | [VIZ lists Tatsuki Fujimoto](https://shop.viz.com/collections/manga/products/chainsaw-man-vol-1) | Set creator to Tatsuki Fujimoto; preserve the translator and letterer as contributors. |
| 13 | 9781612622774 | William Flanagan | [Penguin Random House lists Hiro Mashima](https://www.penguinrandomhouse.com/books/643258/fairy-tail-2-by-hiro-mashima/) | Set creator to Hiro Mashima; inspect the edition credits before assigning a role to William Flanagan. |
| 6 | 9781569319017 | Editor and translator names | [VIZ lists story and art by Eiichiro Oda](https://www.viz.com/manga-books/mangaen/one-piece-volume-1/product/139) | Set creator to Eiichiro Oda; preserve the existing editor and translator credits as contributors. |
| 26 | 9781421592114 | Ukyō Kodachi alone | [VIZ credits creation/supervision, art and script separately](https://www.viz.com/manga-books/manga/boruto-naruto-next-generations-volume-1-0/product/5104/paperback) | Review whether the primary creator field should include the credited team; record each role explicitly. Review the other Boruto editions independently. |
| 2 | 9781974720149 | Gege Akutami | [VIZ English edition is Jujutsu Kaisen 0](https://www.viz.com/manga-books/manga/jujutsu-kaisen/product/6537/paperback) | Keep the Japanese title as an alternative/original title and review the English display title. |

The Reader catalog and BON currently read the same linked `authors` name, so incorrect stored creator attribution appears in both. The ISBN lookup merges source author arrays without contributor-role separation; a new lookup may therefore suggest production credits as creators. The targeted enrichment change now moves clearly labeled translation, editor and letterer credits into the contributor suggestion when a title-matched manga source supplies a creator. It does not rewrite existing records.

Before applying these proposals, the librarian should compare the physical copies and review the exact edition credits. Use the existing Admin edit flow to correct approved records. No inventory or ISBN changes are needed.

The public availability RPC currently returns HTTP 404 in the live Supabase project. `supabase/replacement/038_public_catalog_availability.sql` defines that read-only aggregate, but it appears not to be installed or visible in the PostgREST schema cache. BON and the Reader catalog should keep guest availability unknown until the function is reviewed and applied; authenticated readers can still use their permitted copy records.

The source grants `EXECUTE` to `anon` and `authenticated`; `002_access_draft.sql` grants schema usage. The RPC call supplies `Content-Profile: sora_v2`, so the deployed Supabase API must also expose `sora_v2`. A 404 alone cannot distinguish an unapplied migration from a stale PostgREST function cache. Check `pg_proc` for `sora_v2.public_catalog_availability(integer[])`, inspect its grants, and confirm `sora_v2` is among the API's exposed schemas. Migration 038 now requests a schema cache reload after creating the function. No production SQL was run as part of this refinement.
