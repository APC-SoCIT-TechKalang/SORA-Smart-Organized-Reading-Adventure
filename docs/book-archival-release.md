# Book archival release

## Integration candidate verification

Apply pending migrations by **full filename**, in this order:

1. `041_username_and_admin_membership.sql` (teammate migration; only if not already applied).
2. `042_safe_catalog_removal.sql` (teammate migration; required for archived history and catalog views).
3. `043_bulk_book_archival.sql` (previously named 041_book_archival.sql).
4. `044_bulk_edit_series.sql` (previously named 042_bulk_edit_series.sql).

Do not reapply the original duplicate-numbered files. Check the project migration history first. These files live in `supabase/replacement/` and must be applied through the authorized Supabase SQL Editor. Wait for each successful transaction before continuing. Do not run `docs/catalog-corrections-review-2026-11-30.sql`.

The isolated PostgreSQL test (`scripts/check-archive-migrations.cjs`) executes migrations 043/044 against synthetic schema and records. It verifies authorization, active sessions, atomic failure, checkout blocking, restore, inventory/history retention, and preservation of volume numbers/ISBNs during series edits. It does not certify the full production schema, RLS configuration, or concurrent load. After applying migrations, staff should archive and restore a dedicated staging record and verify Reader/BON visibility before promoting the code.

Main integration conflicts were resolved in CompleteAddVolume, EditBookCover, bon-chat, CatalogGrid, Catalog, and catalog-series tests. Both applications build; Reader 43 and Admin 66 tests pass. No production database writes or archival have been performed. Device/browser layout verification remains outstanding because browser automation access is unavailable.

Apply `supabase/replacement/043_bulk_book_archival.sql`, then `044_bulk_edit_series.sql` in Supabase SQL Editor as the project administrator. Neither script archives books or changes copy identifiers. Do not execute the older catalog correction script. Migration 043 adds one nullable column, an index, an authorized archive RPC, and a checkout trigger. It must be applied before releasing the Reader code, which selects `archived_at`.

In Admin Book Management, open **Archive and restore books**. Choose Active books, search if needed, Select all matching or choose individual rows, then Archive selected and confirm. Return any copies held by readers first. An invalid selection fails atomically. Use Archived books and Restore to reverse the operation. Existing catalog Add, Bulk Add, Edit and Bulk Edit controls remain available. The archive panel also supports Bulk Edit for up to 100 selected books.

Bulk Edit changes only checked fields. Series name can be shared across volumes without changing volume numbers or ISBNs. Unchecked fields retain their values. Archived books retain copies and history; no inventory rows are deleted. Do not reassign existing copy IDs or reuse their barcodes for new books: register a new edition/copy and retain the old identity for historical records. Physical RFID reuse requires a separate validated deactivation/reassignment process and is not performed by archival.

Before production: run migrations in a staging database and verify librarian authorization, denied Reader calls, active-copy rejection, restore, and simultaneous borrow/archive behavior. No local PostgreSQL test instance is configured in this workspace, so SQL runtime verification remains required. Latest main has been integrated, including metadata recheck, catalog loading states, mobile expansion positioning, safe catalog removal, and archived history support. No production books have been archived.
