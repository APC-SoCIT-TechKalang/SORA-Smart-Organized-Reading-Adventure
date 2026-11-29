# BON preview verification

## Current evidence

Guest catalog retrieval and real OpenRouter conversations have been tested. Authenticated availability, history and cross-reader isolation still require dedicated test accounts. Normal automated tests mock the history endpoint and do not prove live RLS behavior.

The working checkout is `main` at `0e725a5`. On verification, GitHub `main` was `503f21ca723e8389c6d68e67950f33c86266fd6a`, 23 commits ahead. The local branch has no commits absent from the remote, but the remote changes both `api/bon-chat.ts` and `src/components/BonChatbot.tsx`, so a direct pull into the uncommitted BON work is unsafe.

A credential-free source backup was created at `.local-backups/bon-work-before-sync-0e725a5.zip`, with a tracked-file patch at `.local-backups/bon-local.patch`. Neither backup contains `.env.local` files. A disposable clone of `503f21c` was used to preview the integration; the real branch and working files were not merged, reset, or checked out.

The preview retained the remote recommendation-state/shortlist work and combined it with the local server-side catalog/history retrieval, strict recommendation validation, and honest provider error handling. Its TypeScript production build passed. The full reader suite reported 33 of 34 passing; the one failure is an existing remote catalog-series grouping expectation and does not touch a BON integration file. Targeted BON tests reported 14 of 14 passing.

## Verify deployment source

In the repository terminal run:

```powershell
git ls-remote origin refs/heads/main
git fetch origin
git log --oneline HEAD..origin/main
git diff HEAD origin/main -- apps/bonbon-ui-user
```

Fetching updates remote references without merging working files. The public deployment returned HTTP 200 from Vercel and served the Tankobonbon reader application. Its deployed bundle contains the remote recommendation-state UI, reader activity support, `Reset book preferences`, and the older `cannot verify every requirement` wording. This explains why deployed chatbot behavior was absent from the old local `0e725a5` checkout.

The public site does not expose its connected repository, production branch, root directory, deployment commit, or environment settings. In Vercel, open the project serving `tankobonbon-reader.vercel.app`. Check Settings > Git for the repository and production branch, Settings > Build and Deployment for the Root Directory (expected `apps/bonbon-ui-user`), then inspect the production deployment's Source commit. Confirm the build command is `npm run build` (or the documented `npm ci && npm run build`) and that the required environment variable **names** exist for the Production and Preview environments. Never copy their values into tickets, screenshots, logs, or chat.

## Live recommendation check

From apps/bonbon-ui-user, with the existing .env.local:

```powershell
$env:BON_LIVE_TEST='1'
node --experimental-strip-types scripts/bon-live-check.mjs
```

Eight prompts make paid API calls. The script uses guest access, performs no database writes, and never uses a reader token. Output contains catalog IDs, reasons, latency and provider usage, never credentials.

## Dedicated reader verification

No dedicated reader token variable is currently configured locally. Create two synthetic reader accounts through the existing approved registration and activation flow. Use test-only email addresses and fictional names, with no real reader details. Do not borrow a real reader account. Activate the accounts through the normal librarian workflow and assign only dedicated test cards/copies. Use the existing UI to establish synthetic reading activity; do not insert or rewrite attendance or history directly in SQL.

Sign into reader A in one browser profile and reader B in another. Confirm their distinct synthetic histories in My Shelf. Ask BON for recommendations based on history, then ask to exclude previously read books. Compare returned IDs against each account's history and shelf availability. A request containing another reader ID or forged client readingHistory must not alter the backend's authenticated history. An invalid/expired token must not expose history. Observe database requests in browser DevTools without copying tokens into logs or chat.

Test availability with known test copies in In-Shelf and With Reader states. Guest responses must say availability requires sign-in rather than treating unknown counts as zero. History lookup failure should allow general recommendations; catalog failure should produce a clear error without invented titles.

Authenticated live tests have not been completed because no dedicated test-reader session was supplied. Do not place an access token in `.env.local`, commit it, or enable it in the guest test script: authenticated BON requests can write AI audit records. Perform the checks interactively in two isolated browser profiles, then sign out and delete/revoke the synthetic sessions when finished.

## Error handling verified

Mocked handler tests verify that:

- an OpenRouter timeout returns 504 and no fabricated recommendations;
- an upstream provider failure returns 502 and no keyword fallback;
- guest-only availability requests ask the reader to sign in;
- a valid empty model result remains empty;
- invented catalog IDs are removed;
- weak matches and candidates with unmet mandatory requirements are removed.

These checks use no OpenRouter credits and no live reader data.

## Safe integration and rollback

1. Keep the backup archive until the preview has been accepted.
2. Integrate from a clean branch based on `origin/main`, not by pulling over the dirty checkout.
3. Reconcile the two BON conflicts intentionally: preserve the remote recommendation state and UI flow, plus the local server trust boundary and strict error handling.
4. Run reader tests and production build. Resolve the remote catalog-series test failure before release or record it as an accepted blocker.
5. Inspect the final diff for `.env*`, tokens, generated `dist`, and backup files before committing.
6. Create one reviewed integration commit only after approval, push it to a preview branch, and deploy that branch to Vercel Preview before production.

Rollback is source based: keep the last known-good Vercel production deployment available for Promote/Rollback, and retain the pre-sync commit `0e725a5` plus the source backup until acceptance. No database rollback is needed for the BON code integration because this work adds no migration or data write.

## Acceptance limits

Model fit labels are judgments, not calibrated confidence. Server filtering excludes weak judgments and failed explicit requirements, but cannot prove story interpretations. No book should be considered a verified trait match merely because an AI explanation sounds plausible. Preview acceptance still requires authenticated tests and Vercel source confirmation.
