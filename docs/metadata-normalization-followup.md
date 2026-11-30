# Metadata normalization follow-up

The title formatter previously trusted a series field ending in a volume label, which could produce `One Piece Vol., Vol. 3`. Shared cleanup now removes repeated markers and trailing series markers before edition formatting. Formatting remains the existing `Series, Vol. N` convention; curated subtitles and special-edition safeguards remain in place. `Kaiju No. 8`, `86—EIGHTY-SIX`, and `20th Century Boys` are not stripped.

Admin AI cleanup previously filled a synopsis only when it was empty. Japanese/Korean/Chinese/Cyrillic descriptions now trigger the existing AI request, with explicit English translation instructions. A non-English result is withheld and the synopsis is flagged for review rather than published. This is script detection, not comprehensive language detection: Latin-script foreign languages still require review. No live AI translation success is claimed by this release.

Tagged translators/editors/letterers/typesetters from primary source credits are retained in contributors rather than treated as creators. Unlabeled incorrect attribution still needs source verification and librarian review. No series-specific author assignments are hardcoded.

Existing or archived editions in registration now have **Edit shared edition metadata**, opening the existing persisted Admin editor and metadata recheck workflow. Saving requires confirmation; ISBN is protected in the editor. Bulk Add refreshes lookup metadata after saving. Single Add may need a fresh lookup to refresh its preview. Supported fields follow the existing schema; there is no new language, subtitle, or contributor column in this release. Inventory registration and restore remain separate actions.

Bulk Add sorts completed batches by series, numeric volume, and ISBN without re-fetching successful results. Existing production metadata is not automatically rewritten. To repair old entries: open Edit shared edition metadata, use Recheck metadata, review suggested changes, confirm the canonical series and creator against the edition, then Save. Admin and Reader grouping use the persisted series and material type, so consistent verified series names are required.

Archived books were **not deleted**. The earlier production secret-key execution restriction remains unresolved, and the existing delete operation intentionally refuses records with copies or history. Do not remove history or identifiers to bypass it. Use Archived Books management for unused records; retain archived records with historical dependencies.
