# Bulk ISBN cooldown handling

The prior queue ran three edition lookups concurrently and retried failures after about one second. Each edition can make multiple provider requests. Provider `Retry-After` headers were lost when adapters returned their status to the route, so the browser could not wait for the actual cooldown.

The updated path preserves seconds/date-based cooldowns through the provider scheduler, Google/Open Library adapters, and the lookup API. A provider cooldown response includes its remaining wait, even when the server skips a request during an existing cooldown. Unknown 429 cooldowns default to 30 seconds. Successful fallback metadata is still returned immediately when another provider can identify the edition.

Bulk registration and collection-import metadata checks now use one worker. Temporary limits display a countdown in the queue and footer, then retry automatically. Retries are bounded to three attempts; long cooldowns or persistent limits pause the remaining batch with its queue intact. Removal/unmount cancels waiting retries. Authentication, no-match errors, registration RPCs and inventory writes are not automatically retried by this helper.

No provider quotas, librarian permissions, registration requirements or database guards are weakened. This does not bypass daily quotas or guarantee that a source has metadata for a particular ISBN. Provider cooldown tracking remains scoped to a server instance; multiple users or deployments can still share an upstream quota.

Verification uses an injected clock and fixture responses, not intentional live rate-limit flooding. Tests cover full wait intervals, missing/date headers, bounded persistent failures, long quota pauses, cancellation, authentication/no-match behavior, fallback preservation, and remaining server cooldown headers. No production inventory is changed.
