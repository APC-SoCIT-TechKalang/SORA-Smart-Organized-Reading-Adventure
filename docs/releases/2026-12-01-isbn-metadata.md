# ISBN metadata production release — December 1, 2026

## Release inputs and rollback baseline

- Metadata feature: `3d206b5`; verified Preview head: `86b3d2b`.
- Pre-release main/production commit: `c2da625578ac6ccda05c4914d0ce60d8373efdcb`.
- Teammate camera scanner, reward redemption, kiosk and mobile updates are ancestors of this release and remain included.
- Admin: https://sora-library-admin.vercel.app/
- Reader: https://tankobonbon-reader.vercel.app/
- Previous successful Admin deployment: https://vercel.com/jared-christian-gatchalians-projects/admin-portal/GnhNDHeHovMBcjWK8ySwykEAkigE
- Previous successful Reader deployment: https://vercel.com/jared-christian-gatchalians-projects/tankobonbon-reader/DGY88BNzkHWCfH1FTuePxzucpcvU

The final merge hash and production deployment results are reported in the release response and GitHub commit statuses. Local read-only HTTP fingerprints and check logs are under ignored `outputs/production-release/`.

## Review and compatibility

Reviewed all changes from current main, including the earlier evidence-enrichment/diagnostic work merged into Preview. Publisher recovery, evidence validation, automatic configurable Luna enrichment, source-backed ratings, shared title/facet formatting, series reconciliation, draft safety and Bulk Add changes remain included. No unrelated teammate files are reverted.

The remaining BulkEditVolumes lint error was corrected by associating the asynchronous inventory result with the current selection/options key. Loading, data and errors are derived from that key; stale results cannot enable submission for a new selection. The inventory RPC and save behavior are unchanged.

Format/binding dropdowns remain removed from registration forms. Verified binding values stay in state/payloads; unknown binding does not block registration. Digital editions remain blocked. Tests cover preserving librarian edits, copies/shelves, bindings and unsupported ratings through recheck and draft restoration.

No SQL files differ from main. Migrations 047 and 048 have identical Git blobs before/after this release; neither is reapplied. There is no new database migration or schema dependency. No production copy registration, catalog mutation or inventory transaction is part of verification.

Diagnostics are guarded server-side by `diagnosticPanelEnabled()`. Production remains disabled even if `CATALOG_DIAGNOSTICS=1`; the diagnostic payload is omitted and the panel has no report to render. The production-disable and sanitized-export regression tests pass.

## Release gates

- Admin automated tests: 116 passed.
- Reader automated tests: 47 passed.
- Dedicated Admin and Reader TypeScript checks: passed.
- Full Admin ESLint: zero errors, 37 warnings.
- Full Reader ESLint: zero errors, 17 warnings.
- Both production builds: passed. Existing image/hooks and Reader bundle-size warnings remain non-blocking.
- Vercel Node packaging/startup smoke test: passed with executable shared modules; GET returns the intended 405 instead of a startup failure.
- Isolated PGlite archival/authorization checks: passed.
- Isolated migration 048 trigger checks: digital insert/reassignment rejected, printed bindings accepted, existing copies preserved. This execution uses an in-memory fixture, not Supabase.
- Pre-release public HTTP: both homepages and sampled script assets returned 200; Admin ISBN POST without authentication returned 401; Reader BON GET returned 405.

The earlier 60-edition captured-source comparison improved lookup responses from 40 to 60 and records without review requirements from 15 to 33. These are replay results, not authenticated production or live Luna results. See `../metadata-reliability-preview.md` for the full audit and limitations.

## Live verification limits

OpenRouter publicly lists the configured Luna model, but no authenticated completion was performed in this workspace. Local credentials are unavailable and browser access was not approved. Production environment-variable values, live AI acceptance, tokens/costs, authenticated form screenshots and actual staff registration are not claimed as verified.

Post-deploy verification must remain read-only: check GitHub/Vercel statuses for the release SHA, retrieve both production pages and their script assets, compare asset fingerprints with the recorded baseline, and check unauthenticated API protections. Do not create test inventory to prove deployment success.

## Rollback

For immediate recovery, open each previous deployment linked above and use Vercel's rollback/promote-to-production controls for both projects. This changes serving code and does not require a database rollback. Vercel account access is required.

For a durable Git rollback, use the final release merge SHA reported with this release:

```sh
git switch main
git pull --ff-only origin main
git revert -m 1 <release-merge-sha>
git push origin main
```

Review any later teammate changes before reverting; do not reset or force-push main. The first parent is the pre-release main baseline. Reverting this merge removes the release changes while retaining that baseline, including its teammate updates. Do not revert migrations 047/048 or run inventory updates. Monitor both resulting Vercel deployments and repeat the read-only checks.
