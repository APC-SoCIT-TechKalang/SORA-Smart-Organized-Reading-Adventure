# Admin series grouping correction

The live Admin workspace uses `admin_catalogue_members` and `admin_catalogue_page` in PostgreSQL, not the older TypeScript `groupCatalogue` helper. The SQL included the creator string in every series key, splitting explicit series when one edition credited only a writer and others credited writer plus illustrator. Reader already trusts an explicit normalized series name plus material type. The correction mirrors that decision in SQL, keeping creator matching for inferred relationships. It does not change Reader or BON code.

Apply `supabase/replacement/045_admin_verified_series_grouping.sql` in the authorized Supabase SQL Editor after 042–044. It replaces one read-only view and one catalog query function inside a transaction. No book, author, copy, identifier, or reading row is updated. Existing function/view privileges and security-invoker behavior are retained. Archived books remain excluded. A single-volume entry retains its full title; multi-volume series use the series name. Different editions remain separate detail records but share a distinct volume count. Shelf counts still count actual copy rows.

After successful execution, refresh Admin Book Management and open the series. The reported five-volume/seven-copy dataset should be one series, with individual edition and copy actions still available. This is a database-side fix, so Vercel deployment alone does not activate it.

Regression command (install `@electric-sql/pglite` in an isolated test directory and set `SORA_PGLITE_MODULE` to its absolute module path):

```
node --experimental-strip-types scripts/check-admin-series-grouping.mjs
```

The test executes the actual migration and Admin query against synthetic records and compares results with Reader `groupCatalog` on the same dataset. It verifies five volumes/seven copies, editions counted once, material separation, unrelated inferred creators, and archive/restore. All 71 Admin and 43 Reader tests, both TypeScript checks, and both production builds passed. No browser/mobile or production-data changes were performed.
