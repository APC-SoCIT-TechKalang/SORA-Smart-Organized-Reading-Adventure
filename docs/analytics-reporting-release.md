# Active analytics and library synchronization

## Active analytics

Most Read Books, Least Read Books and Genre Activity include active catalog books
within the selected reporting period. Most Read This Month uses the Manila calendar
month. Archived books are excluded automatically. Restoring a book makes its
existing activity eligible again. Active books retain their recorded statistics.

No reset timestamp or environment variable is required. The old
`NEXT_PUBLIC_ANALYTICS_BASELINE_AT` setting is ignored and may be removed from
Vercel at convenience. Historical session totals, minutes, points, quests and
payments are unaffected. Reports continue to use their selected dates.

## Synchronization

Both applications retain coalesced Supabase Postgres Changes subscriptions,
serialized refreshes, reconnect refreshes, visibility refreshes and a 60-second
visible-tab fallback. They listen to the existing `terminal_card_sync` signal
alongside books, copies, sessions, seats, users, quests and user quests.

Migration 050 is not required and its unexecuted draft has been removed. Migration
023 already publishes the terminal signal for card and user changes. It does not
signal every book, seat or session change. Direct table events deliver immediate
refreshes only when their tables are published and the subscriber's RLS permissions
allow the event. Private copy and session records must retain their access policies.

No database change is required for automatic refresh with the fallback. If immediate
delivery is required for every authorized table event, an administrator must verify
publication membership in Supabase Realtime. Enabling additional table publications
requires approval. Public readers may still rely on the fallback where RLS prevents
direct events. Do not relax RLS to accelerate a refresh.

If the earlier optional migration was applied separately, this release does not
drop its database table or triggers. They can remain while a separate cleanup is
reviewed.

## Verification

Regression tests cover archive exclusion, restored eligibility, retained historical
totals, ignored legacy timestamps, Manila month boundaries and coalesced refreshes.
Use two authenticated browser sessions in Preview to check seat reservation/release,
returning, shelving, checkout, archive and restore through normal workflows.
Runtime publication membership and cross-session event delivery require live access.
