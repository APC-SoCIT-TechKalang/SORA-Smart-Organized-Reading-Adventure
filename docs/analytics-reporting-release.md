# Analytics reporting and synchronization

## Reporting baseline

Set `NEXT_PUBLIC_ANALYTICS_BASELINE_AT` on the Admin Vercel environment to an
approved ISO timestamp with timezone, then redeploy. For example,
`2026-12-01T00:00:00+08:00` starts active rankings at midnight in Manila.
Configure Preview first. Production configuration requires approval.

The setting applies to most-read and least-read rankings and genre activity,
including BON Analytics. The overview also restricts its ranking to the current
Manila calendar month. Least-read includes active catalog books with zero new
sessions. Recorded sessions, minutes, points, checkout records and historical
totals are retained. Unset the setting and redeploy to undo the reporting reset.
An unset or invalid value leaves activity included.

## Realtime prerequisite

Review `supabase/replacement/050_library_realtime_invalidation.sql` before applying
it to an approved test database. It adds a public revision counter and statement
triggers. The counter contains no reader details. Existing table policies remain
in force. The script has not been applied by this release.

After approval, apply the script to the intended environment and open two sessions.
Use existing normal workflows to verify seat reservation/release, borrowing,
returning, shelving, checkout payments, archive and restore. Confirm that the other
session updates automatically. Do not register copies or alter production records
solely for testing. Without the publication prerequisite, authorized events already
published can still invalidate data and a 60-second visible-tab fallback remains.

## Verification limits

Automated tests and builds verify calculations and compilation. Authenticated
cross-device event delivery, production publication membership and runtime RLS
visibility require deployment access. A successful build does not establish those
conditions. Existing metadata with no meaningful genre remains Uncategorized and
requires a librarian-approved metadata correction.
