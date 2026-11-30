# Metadata edition safety release

Root causes: title-only series enrichment accepted different adaptations; publisher names implied manga; series templates were not filtered by material type; unfinished queue placeholders were rendered as failures.

Changes: require matching known adaptation for AniList/Jikan enrichment; extend enrichment to known light novels; preserve exact-edition volume/cover; constrain library inheritance by material type and exact series; reuse missing original/romanized titles, themes and demographic; prevent high-confidence AI from replacing a populated author or known format; leave unverified age ratings for review; flag missing synopsis; strip explicit parenthesized material labels; show pending rows as skeletons and preserve scan order.

No migration or production inventory changes. Existing model configuration is unchanged.

Public live check: Open Library/Internet Archive and image validation returned metadata and readable covers for 10/10 ISBNs: Blue Lock 1?5, Sword Art Online 1, Re:Zero 1, Slime 2 (9781975301118), Classroom of the Elite 1?2 (9781642751376, 9781642751390). This checks retrieval, dimensions and content type, not visual edition correctness or the authenticated AI endpoint.

Limitations: unknown adaptations remain conservative; existing provider errors require librarian correction. This release does not implement a new publisher metadata adapter, batch-wide creator alias consensus, or verified alternative-title storage. Authenticated browser/AI integration and visual cover identity still require live staff verification. Series descriptions from enrichment are not yet explicitly labelled in the synopsis field. Do not treat this release as complete fulfillment of the broader metadata roadmap.
