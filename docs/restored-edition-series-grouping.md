# Restored editions and series grouping

Older editions can have no series assignment and imported translator/letterer credits in the author field. Migration 045 requires exact creator agreement for title-derived series, so those editions stay separate after restoration. Restore itself correctly preserves their metadata.

Apply the full `supabase/replacement/046_restored_edition_series_grouping.sql` file in the Supabase SQL Editor as project administrator, after migration 045. Then refresh Admin Book Management. No additional data correction SQL is needed.

Migration 046 replaces the read-only grouping view and catalog page function and adds a pure creator-normalization function. It creates no tables or columns and performs no catalog, copy, identifier or history updates. It preserves librarian authorization and excludes archived books. Parent cards prefer a recorded story creator over explicitly labelled production credits.

A numbered edition may join an existing verified series of the same normalized name and material type when its creator agrees after removing explicitly labelled production credits, or when its attribution consists only of those credits. Unlabelled conflicting creators, unknown roles, ambiguous attributions and different material types stay separate. Explicit verified series assignments remain authoritative.

Admin and Reader use matching normalization rules, with SQL/TypeScript parity tested in an isolated PostgreSQL runtime. Individual edition metadata remains visible and editable; this grouping correction does not silently rewrite historical author attribution.

Regression command (using an isolated PGlite installation):

```powershell
$env:SORA_PGLITE_MODULE=(Resolve-Path 'work/shelf-validation/node_modules/@electric-sql/pglite/dist/index.cjs').Path
node --experimental-strip-types scripts/check-admin-series-grouping.mjs
```
