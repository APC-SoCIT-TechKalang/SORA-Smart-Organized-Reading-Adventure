import { aniList, jikan } from './series-providers';
import { fetchYenEditionPaths, recoverPublisherEdition } from './publisher-provider';
import { recoverSeriesMetadata, sharedSeriesFields, type SeriesEvidence } from './series-recovery';
import { openRouter, parseEnrichment, applyAiSuggestions, type GeminiEnrichment } from './ai-enrichment';
import { NextRequest, NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { catalogProviderFetch } from "../../../../lib/catalog-provider-fetch";
import { temporaryAuthFailure } from "../../../../lib/authenticated-request";
import { archiveEdition } from "./archive-provider";
import { cleanSeriesName, synopsisNeedsEnglish } from '../../../../../../shared/catalog-identity';
import { createClient } from "@supabase/supabase-js";
import { standardCatalogTitle } from "../../../../lib/catalog-title";
import {
  type BookMetadata,
  type FormMetadata,
  aniListAdapter,
  catalogFailure,
  completeIsbn13,
  emptyBookMetadata,
  fromFormMetadata,
  googleAdapter,
  isbn13,
  jikanAdapter,
  likelyManga,
  mangaSearchTitle,
  mergeMangaEnrichment,
  mergeMetadata,
  openLibraryAdapter,
  professionalSynopsis,
  resolveEditionIdentity,
  hasJapaneseCharacters,
  numericAgeRating,
  normalizeGenreLabels,
  isMetadataIdentifier,
  sameIsbn,
  toFormMetadata,
  validIsbn,
  validateCoverUrl,
} from "./metadata";

export const runtime = "nodejs";

const loadPublisherIndex = unstable_cache(fetchYenEditionPaths, ["yen-press-isbn-paths-v1"], { revalidate: 86400 });

type SourceResult = { metadata: BookMetadata | null; source: string; status: number; rejectedReason?: string };
type TitleCandidate = {
  id: string;
  source: string;
  title: string;
  subtitle: string;
  coverUrl: string;
  metadata: FormMetadata;
  coverCandidates: string[];
};
const lookupWindows = new Map<string, { count: number; expires: number }>();

const formFieldNames: Record<string, string> = {
  title: "title", author: "author", publisher: "publisher", imprint: "imprint",
  series_name: "series", volume_number: "volume", age_rating: "age rating",
  genres: "genres", themes: "themes", demographic: "demographic",
  description: "synopsis", cover_image_url: "cover",
};

async function validatedCoverUrls(urls: string[]) {
  const valid: string[] = [];
  const candidates = [...new Set(urls)].slice(0, 8);
  for (let offset = 0; offset < candidates.length; offset += 3) {
    const checked = await Promise.all(candidates.slice(offset, offset + 3).map(url => validateCoverUrl(url)));
    valid.push(...checked.filter(Boolean));
  }
  return valid;
}

function sourceFields(primary: BookMetadata, secondary: BookMetadata | undefined, primaryName: string, secondaryName: string) {
  const has = (metadata: BookMetadata | undefined, key: keyof BookMetadata) => Boolean(metadata?.[key] && (Array.isArray(metadata[key]) ? (metadata[key] as string[]).length : String(metadata[key]).trim()));
  const fieldMap: Partial<Record<keyof FormMetadata, string>> = {};
  const mappings: Array<[keyof FormMetadata, keyof BookMetadata]> = [
    ["title", "title"], ["author", "authors"], ["publisher", "publisher"], ["publication_date", "publicationDate"], ["imprint", "imprint"],
    ["series_name", "series"], ["volume_number", "volume"], ["description", "description"],
    ["cover_image_url", "coverUrls"], ["genres", "genres"],
  ];
  for (const [formKey, bookKey] of mappings) fieldMap[formKey] = has(primary, bookKey) ? primaryName : has(secondary, bookKey) ? secondaryName : "";
  return fieldMap;
}

const openLibraryHeaders = {
  "User-Agent":
    "SORA-Tanakobonbon/1.0 (library cataloging project; contact: library-admin@example.invalid)",
};

async function googleBooks(isbn: string): Promise<SourceResult> {
  const url = new URL("https://www.googleapis.com/books/v1/volumes");
  url.searchParams.set("q", `isbn:${isbn}`);
  url.searchParams.set("maxResults", "10");
  if (process.env.GOOGLE_BOOKS_API_KEY)
    url.searchParams.set("key", process.env.GOOGLE_BOOKS_API_KEY);
  const response = await catalogProviderFetch(url, {
    signal: AbortSignal.timeout(8000),
    next: { revalidate: 86400 },
  });
  if (!response.ok) return { metadata: null, source: "Google Books", status: response.status, rejectedReason: `HTTP ${response.status}` };
  const result = (await response.json()) as {
    items?: Array<{ volumeInfo?: Record<string, unknown>; saleInfo?: { isEbook?: boolean } }>;
  };
  const match = result.items?.find(({ volumeInfo: candidate }) => {
      const identifiers = Array.isArray(candidate?.industryIdentifiers)
        ? (candidate.industryIdentifiers as Array<{ identifier?: string }>)
        : [];
      return identifiers.some((identifier) =>
        sameIsbn(String(identifier.identifier ?? ""), isbn),
      );
    });
  const info = match?.volumeInfo;
  const metadata = info ? googleAdapter(info, isbn) : null;
  if (metadata && match?.saleInfo?.isEbook && Array.isArray(info?.industryIdentifiers) &&
      info.industryIdentifiers.every(identifier => sameIsbn(String(identifier.identifier ?? ""), isbn))) metadata.format = "Digital";
  return {
    metadata,
    source: "Google Books", status: response.status,
    rejectedReason: info ? undefined : "No exact ISBN match",
  };
}

async function openLibrary(isbn: string): Promise<SourceResult> {
  // The ISBN endpoint is an edition record. Search results are work-level and
  // can mix the titles and volume numbers of several editions.
  try {
    const editionResponse = await catalogProviderFetch(`https://openlibrary.org/isbn/${encodeURIComponent(isbn)}.json`, {
      headers: openLibraryHeaders, signal: AbortSignal.timeout(8000), next: { revalidate: 86400 },
    });
    if (editionResponse.ok) {
      const edition = await editionResponse.json() as Record<string, unknown>;
      const identifiers = [...(Array.isArray(edition.isbn_13) ? edition.isbn_13 : []), ...(Array.isArray(edition.isbn_10) ? edition.isbn_10 : [])].map(String);
      if (identifiers.some(identifier => sameIsbn(identifier, isbn))) {
        const authorLinks = Array.isArray(edition.authors) ? edition.authors as Array<{ key?: string }> : [];
        const authorNames = await Promise.all(authorLinks.slice(0, 3).map(async author => {
          if (!author.key?.startsWith("/authors/")) return "";
          try {
            const authorResponse = await catalogProviderFetch(`https://openlibrary.org${author.key}.json`, {
              headers: openLibraryHeaders, signal: AbortSignal.timeout(5000), next: { revalidate: 86400 },
            });
            if (authorResponse.ok) {
              const record = await authorResponse.json() as { name?: string };
              return record.name ?? "";
            }
          } catch { /* Other providers may still supply authors. */ }
          return "";
        }));
        const work = Array.isArray(edition.works) ? edition.works[0] as { key?: string } | undefined : undefined;
        let description = "";
        if (work?.key?.startsWith("/works/")) {
          try {
            const workResponse = await catalogProviderFetch(`https://openlibrary.org${work.key}.json`, {
              headers: openLibraryHeaders, signal: AbortSignal.timeout(5000), next: { revalidate: 86400 },
            });
            if (workResponse.ok) {
              const record = await workResponse.json() as { description?: string | { value?: string } };
              description = typeof record.description === "string" ? record.description : String(record.description?.value ?? "");
            }
          } catch { /* Edition facts are still usable. */ }
        }
        return { metadata: openLibraryAdapter({ ...edition, author_name: authorNames.filter(Boolean) }, isbn, description), source: "Open Library", status: editionResponse.status };
      }
    }
  } catch { /* Try ISBN-filtered search if the edition endpoint is unavailable. */ }
  const url = new URL("https://openlibrary.org/search.json");
  url.searchParams.set("isbn", isbn);
  url.searchParams.set(
    "fields",
    "key,title,subtitle,author_name,publisher,publish_date,first_publish_year,subject,cover_i,isbn",
  );
  url.searchParams.set("limit", "5");
  const response = await catalogProviderFetch(url, {
    headers: openLibraryHeaders,
    signal: AbortSignal.timeout(8000),
    next: { revalidate: 86400 },
  });
  if (!response.ok) return { metadata: null, source: "Open Library", status: response.status, rejectedReason: `HTTP ${response.status}` };
  const result = (await response.json()) as {
    docs?: Array<Record<string, unknown>>;
  };
  const info = result.docs?.find((candidate) => {
    const identifiers = Array.isArray(candidate.isbn)
      ? candidate.isbn.map(String)
      : [];
    return identifiers.some((identifier) => sameIsbn(identifier, isbn));
  });
  if (!info) return { metadata: null, source: "Open Library", status: response.status, rejectedReason: "No exact ISBN match" };
  let description = "";
  if (typeof info.key === "string" && info.key.startsWith("/works/")) {
    try {
      const workResponse = await catalogProviderFetch(
        `https://openlibrary.org${info.key}.json`,
        {
          headers: openLibraryHeaders,
          signal: AbortSignal.timeout(5000),
          next: { revalidate: 86400 },
        },
      );
      if (workResponse.ok) {
        const work = (await workResponse.json()) as {
          description?: string | { value?: string };
        };
        description =
          typeof work.description === "string"
            ? work.description
            : String(work.description?.value ?? "");
      }
    } catch {
      /* Edition-level metadata remains useful if the work request fails. */
    }
  }
  return {
    metadata: openLibraryAdapter(info, isbn, description),
    source: "Open Library", status: response.status,
  };
}

async function aniListCandidates(
  search: string,
  isbn: string,
): Promise<TitleCandidate[]> {
  const query = `query ($search: String!) {
    Page(page: 1, perPage: 6) {
      media(search: $search, type: MANGA, isAdult: false, sort: SEARCH_MATCH) {
        id title { english romaji native } format description(asHtml: false) genres
        tags { name rank isMediaSpoiler }
        coverImage { extraLarge large }
        staff(perPage: 10, sort: RELEVANCE) { edges { role node { name { full native } } } }
      }
    }
  }`;
  const response = await fetch("https://graphql.anilist.co", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query, variables: { search } }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return [];
  const result = (await response.json()) as {
    data?: { Page?: { media?: Array<Record<string, unknown>> } };
  };
  return (result.data?.Page?.media ?? []).map((item) => {
    const titles =
      item.title && typeof item.title === "object"
        ? (item.title as Record<string, unknown>)
        : {};
    const base = emptyBookMetadata(isbn);
    base.title = search;
    const metadata = aniListAdapter(item, base);
    const subtitle = [titles.romaji, titles.native]
      .filter(
        (value) =>
          typeof value === "string" && value && value !== titles.english,
      )
      .join(" · ");
    return {
      id: `anilist-${String(item.id ?? titles.romaji ?? search)}`,
      source: "AniList",
      title: String(titles.english ?? titles.romaji ?? search),
      subtitle,
      coverUrl: metadata.coverUrls[0] ?? "",
      metadata: toFormMetadata(metadata),
      coverCandidates: metadata.coverUrls,
    };
  });
}

async function jikanCandidates(
  search: string,
  isbn: string,
): Promise<TitleCandidate[]> {
  const url = new URL("https://api.jikan.moe/v4/manga");
  url.searchParams.set("q", search);
  url.searchParams.set("limit", "6");
  url.searchParams.set("sfw", "true");
  const response = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    next: { revalidate: 604800 },
  });
  if (!response.ok) return [];
  const result = (await response.json()) as {
    data?: Array<Record<string, unknown>>;
  };
  return (result.data ?? []).map((item) => {
    const base = emptyBookMetadata(isbn);
    base.title = search;
    const metadata = jikanAdapter(item, base);
    const subtitle = [item.title, item.title_japanese]
      .filter(
        (value) =>
          typeof value === "string" && value && value !== item.title_english,
      )
      .join(" · ");
    return {
      id: `jikan-${String(item.mal_id ?? item.title ?? search)}`,
      source: "Jikan",
      title: String(item.title_english ?? item.title ?? search),
      subtitle,
      coverUrl: metadata.coverUrls[0] ?? "",
      metadata: toFormMetadata(metadata),
      coverCandidates: metadata.coverUrls,
    };
  });
}

async function gemini(
  metadata: FormMetadata,
): Promise<GeminiEnrichment | null> {
  if (!process.env.GEMINI_API_KEY) return null;
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash-lite";
  const evidence = {
    isbn: metadata.isbn,
    title: metadata.title,
    original_title: metadata.original_title,
    romanized_title: metadata.romanized_title,
    author: metadata.author,
    contributors: metadata.contributors,
    publisher: metadata.publisher,
    imprint: metadata.imprint,
    description: metadata.description,
    source_categories: metadata.genres,
    series: metadata.series_name,
    volume: metadata.volume_number,
    book_type: metadata.book_type,
    demographic: metadata.demographic,
    age_rating: metadata.age_rating,
    themes: metadata.themes,
  };
  const prompt = `Suggest library classification fields from this ISBN evidence. Never change ISBN, title, author, publisher, imprint, publication data, series, volume, or cover. Write one concise, professional paragraph for description. Rewrite a supplied description using its facts; if absent, describe only the verified premise supported by title, genres, and themes. Do not invent characters, events, outcomes, or plot details. If those fields cannot support a meaningful synopsis, leave description empty. Leave other unsupported fields empty. Return JSON only. demographic: Shonen, Shojo, Seinen, Josei, Children, Young Adult, Adult, General, or empty.\n${JSON.stringify(evidence)}`;
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 500,
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              age_rating: { type: "STRING" },
              demographic: { type: "STRING" },
              themes: { type: "STRING" },
              genres: { type: "STRING" },
              description: { type: "STRING" },
              confidence: { type: "STRING", enum: ["low", "medium", "high"] },
            },
            required: [
              "age_rating",
              "demographic",
              "themes",
              "genres",
              "description",
              "confidence",
            ],
          },
        },
      }),
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!response.ok) return null;
  const result = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const output =
    result.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? "")
      .join("") ?? "";
  try {
    const parsed: unknown = JSON.parse(output);
    return parseEnrichment(parsed);
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  try {
    const authorization = request.headers.get("authorization");
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!supabaseUrl || !supabaseKey)
      return NextResponse.json({ error: "The catalog authentication service is not configured. Contact the administrator.", code: "staff_auth_configuration" }, { status: 503 });
    if (!authorization)
      return NextResponse.json(
        { error: "Staff authentication is required." },
        { status: 401 },
      );
    const client = createClient(supabaseUrl, supabaseKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const replacementSchema = process.env.NEXT_PUBLIC_SORA_SCHEMA !== "public";
    const replacementClient = client.schema("sora_v2");
    const token = authorization.replace(/^Bearer\s+/i, '');
    const { data: authenticated, error: userError } = await client.auth.getUser(token);
    if (userError)
      return NextResponse.json(
        { error: temporaryAuthFailure(userError) ? "Staff authentication is temporarily unavailable. Please retry shortly." : "Your staff session could not be verified. Please sign in again.", code: temporaryAuthFailure(userError) ? "staff_auth_unavailable" : "staff_session_invalid" },
        { status: temporaryAuthFailure(userError) ? 503 : 401 },
      );
    const { data: isAdmin, error: roleError } = replacementSchema
      ? await replacementClient.rpc("is_librarian")
      : await client.rpc("has_role", { required_role: "admin" });
    if (roleError)
      return NextResponse.json({ error: "Staff permissions could not be checked. Please retry shortly.", code: "staff_role_unavailable" }, { status: 503 });
    if (!isAdmin)
      return NextResponse.json(
        { error: "Administrator access is required." },
        { status: 403 },
      );

    const now = Date.now();
    for (const [id, window] of lookupWindows) if (window.expires <= now) lookupWindows.delete(id);
    const staffId = authenticated.user?.id;
    if (!staffId) return NextResponse.json({ error: "Your staff session has expired." }, { status: 401 });
    const window = lookupWindows.get(staffId) ?? { count: 0, expires: now + 60000 };
    if (window.count >= 180) return NextResponse.json({ error: "Lookup limit reached. Pause briefly and retry the remaining books." }, { status: 429, headers: { "Retry-After": "60" } });
    window.count += 1;
    lookupWindows.set(staffId, window);

    const body = (await request.json()) as {
      isbn?: string;
      action?: string;
      query?: string;
      useAi?: boolean;
      forceAi?: boolean;
      seriesBatch?: boolean;
    };
    const enteredIsbn = completeIsbn13(body.isbn ?? "");
    if (!validIsbn(enteredIsbn))
      return NextResponse.json(
        { error: "Enter a valid ISBN-10 or ISBN-13." },
        { status: 400 },
      );
    const canonicalIsbn = isbn13(enteredIsbn);

    if (body.action === "title-search") {
      const query = String(body.query ?? "")
        .replace(/\s+/g, " ")
        .trim();
      if (query.length < 2)
        return NextResponse.json(
          { error: "Enter at least 2 characters to search by title." },
          { status: 400 },
        );
      if (!replacementSchema) {
        const { data: allowed, error: limitError } = await client.rpc(
          "consume_catalog_lookup",
        );
        if (limitError) throw limitError;
        if (!allowed)
          return NextResponse.json(
            {
              error:
                "Too many catalogue searches. Wait a few minutes and try again.",
            },
            { status: 429 },
          );
      }
      const results = await Promise.allSettled([
        aniListCandidates(query, canonicalIsbn),
        jikanCandidates(query, canonicalIsbn),
      ]);
      const candidates = results.flatMap((result) =>
        result.status === "fulfilled" ? result.value : [],
      );
      return NextResponse.json({
        candidates,
      });
    }

    const existingQuery = replacementSchema
      ? await replacementClient.from("books")
          .select("book_id,title,original_title,romanized_title,alternative_titles,series_name,volume_number,contributors,demographic,themes,isbn,publisher,publication_date,imprint,format,book_type,age_rating,book_description,coverimage_url,book_genre,archived_at,authors(author_firstname,author_lastname)")
          .eq("isbn", canonicalIsbn).maybeSingle()
      : await client
          .from("books")
          .select(
            "book_id,title,original_title,romanized_title,author,contributors,series_name,volume_number,isbn,publisher,imprint,format,book_type,demographic,age_rating,themes,description,cover_image_url,book_genres(genre)",
          )
          .eq("isbn", canonicalIsbn)
          .maybeSingle();
    const { data: rawExisting, error: existingError } = existingQuery;
    const existing = rawExisting as Record<string, any> | null;
    if (existingError) throw existingError;
    let existingMetadata: BookMetadata | null = null;
    const existingBookId = existing ? Number(existing.book_id) : null;
    if (existing) {
      const genres = Array.isArray(existing.book_genres)
        ? existing.book_genres.map((item: { genre: string }) => item.genre).join(", ")
        : String((existing as { book_genre?: string }).book_genre ?? "");
      const authorRelation = existing.authors as { author_firstname?: string; author_lastname?: string } | Array<{ author_firstname?: string; author_lastname?: string }> | null;
      const replacementAuthor = Array.isArray(authorRelation) ? authorRelation[0] : authorRelation;
      const storedForm = replacementSchema ? {
        ...toFormMetadata(emptyBookMetadata(canonicalIsbn)), ...existing,
        alternative_titles: Array.isArray(existing.alternative_titles) ? existing.alternative_titles.join("; ") : "",
        author: replacementAuthor ? `${replacementAuthor.author_firstname ?? ""} ${replacementAuthor.author_lastname ?? ""}`.trim() : "",
        description: (existing as { book_description?: string }).book_description ?? "",
        volume_number: existing.volume_number == null ? "" : String(existing.volume_number),
        age_rating: existing.age_rating == null ? "" : String(existing.age_rating),
        cover_image_url: (existing as { coverimage_url?: string }).coverimage_url ?? "",
        genres,
      } : { ...existing, genres, book_genres: undefined };
      existingMetadata = fromFormMetadata(storedForm);
      if (replacementSchema && existing.archived_at && body.action !== "find-cover") {
        return NextResponse.json({ source: "catalog", existingBookId, archived: true,
          metadata: toFormMetadata(existingMetadata), coverCandidates: existingMetadata.coverUrls,
          warnings: ["Existing archived edition. Restore it before adding physical copies. Existing copy statuses are preserved."],
          sources: ["Library catalog"], fieldSources: {}, aiFields: [], reviewFields: [], usable: true });
      }
    }

    if (!replacementSchema) {
      const { data: allowed, error: limitError } = await client.rpc(
        "consume_catalog_lookup",
      );
      if (limitError) throw limitError;
      if (!allowed)
        return NextResponse.json(
          { error: "Too many ISBN lookups. Wait a few minutes and try again." },
          { status: 429 },
        );
    }

    // Google Books is authoritative first; Open Library fills only blanks.
    const found: SourceResult[] = [];
    const attempts: Array<{ source: string; status: number; failed: boolean }> = [];
    const lookupProviders = [googleBooks, openLibrary];
    const publisherRequest = recoverPublisherEdition(canonicalIsbn, emptyBookMetadata(canonicalIsbn), loadPublisherIndex);
    const [lookupResults, indexedPublisher] = await Promise.all([
      Promise.allSettled(lookupProviders.map(lookup => lookup(canonicalIsbn))),
      publisherRequest,
    ]);
    for (const [index, outcome] of lookupResults.entries()) {
      if (outcome.status === "fulfilled") {
        const result = outcome.value;
        attempts.push({ source: result.source, status: result.status, failed: result.status >= 400 });
        console.info("Catalog source result", { isbn: canonicalIsbn, source: result.source, status: result.status, accepted: Boolean(result.metadata), reason: result.rejectedReason });
        if (result.metadata) found.push(result);
      } else {
        attempts.push({ source: lookupProviders[index].name, status: 0, failed: true });
        console.error("Catalog source failure", { isbn: canonicalIsbn, source: lookupProviders[index].name });
      }
    }
    const publisherHint = found.find(result => /yen|j-novel/i.test(result.metadata?.publisher ?? ""))?.metadata;
    const publisherMetadata = indexedPublisher ?? (publisherHint ? await recoverPublisherEdition(canonicalIsbn, publisherHint, loadPublisherIndex, false) : null);
    if (publisherMetadata) found.unshift({ metadata: publisherMetadata, source: publisherMetadata.publisher || "Publisher distributor", status: 200 });
    if (!found.length && !existingMetadata) {
      const recovered = await archiveEdition(canonicalIsbn);
      if (recovered) found.push({ metadata: recovered, source: "Internet Archive", status: 200 });
    }
    const failure = catalogFailure(attempts, found.length + (existingMetadata ? 1 : 0));
    if (failure) return NextResponse.json({ error: failure.error }, { status: failure.status });
    const primary = found[0]?.metadata ?? existingMetadata!;
    const merged = mergeMetadata(primary, ...found.slice(1).map((result) => result.metadata!), ...(existingMetadata && primary !== existingMetadata ? [existingMetadata] : []));
    if (body.action === "find-cover") {
      let urls = await validatedCoverUrls([...(existingMetadata?.coverUrls ?? []), ...merged.coverUrls,
        `https://images.randomhouse.com/cover/${canonicalIsbn}`]);
      if (!urls.length) {
        const recovered = await archiveEdition(canonicalIsbn);
        if (recovered) urls = await validatedCoverUrls(recovered.coverUrls);
      }
      return NextResponse.json({ coverCandidates: urls, isbn: canonicalIsbn, message: urls.length ? "Edition-linked covers found. Review before selecting." : "No usable edition-linked cover was returned. Upload a cover or provide a URL." });
    }
    const initialIdentity = resolveEditionIdentity(merged, found.slice(1).map(result => result.metadata!));
    const base = initialIdentity.metadata;
    const sources = found.map((result) => result.source);
    if (existingMetadata) sources.push("Library catalog");
    const fieldSources = found.length
      ? sourceFields(found[0].metadata!, found[1]?.metadata ?? existingMetadata ?? undefined, found[0].source, found[1]?.source ?? (existingMetadata ? "Library catalog" : ""))
      : sourceFields(existingMetadata!, undefined, "Library catalog", "");

    let normalized = base;
    let mangaEnrichments: SourceResult[] = [];
    if (likelyManga(base) || hasJapaneseCharacters(base.title)) {
      const search = mangaSearchTitle(base);
      const enrichmentResults = await Promise.allSettled([
        aniList(search, base),
        jikan(search, base),
      ]);
      const enrichments = enrichmentResults.flatMap((result) =>
        result.status === "fulfilled" && result.value.metadata
          ? [result.value]
          : [],
      );
      mangaEnrichments = enrichments;
      normalized = mergeMangaEnrichment(
        base,
        ...enrichments.map((result) => result.metadata!),
      );
      if (body.seriesBatch) normalized.contributors = base.contributors;
      if (normalized.authors.join(", ") !== base.authors.join(", ") && normalized.authors.length)
        fieldSources.author = enrichments.find(result => result.metadata?.authors.some(name => normalized.authors.includes(name)))?.source || "Matched manga source";
      const officialEnglishSeries = enrichments.map(result => result.metadata?.series ?? "").find(Boolean) ?? "";
      const romanizedSeries = enrichments.find(result => result.metadata?.series === officialEnglishSeries)?.metadata?.romanizedTitle ?? "";
      const englishIdentity = resolveEditionIdentity(normalized, found.slice(1).map(result => result.metadata!), officialEnglishSeries, romanizedSeries);
      normalized = englishIdentity.metadata;
      if (initialIdentity.volumeConflict) normalized.volume = "";
      if (englishIdentity.usedEnglishFallback) fieldSources.title = "Matched manga series — verify edition title";
      sources.push(...enrichments.map((result) => result.source));
      for (const enrichment of enrichments) {
        for (const key of ["original_title", "romanized_title", "series_name", "demographic", "themes", "genres", ...(body.seriesBatch ? [] : ["contributors"])] as Array<keyof FormMetadata>) {
          if (!fieldSources[key]) fieldSources[key] = enrichment.source;
        }
      }
    }

    const metadata = toFormMetadata(normalized);
    if (existingMetadata?.format === "Digital") metadata.format = "Digital";
    if (hasJapaneseCharacters(metadata.title)) {
      metadata.original_title ||= metadata.title;
      metadata.title = "";
      fieldSources.title = "";
    }
    if (initialIdentity.usedEnglishFallback) fieldSources.title = found.find(result => result.metadata?.title === metadata.title)?.source || fieldSources.title;
    if (initialIdentity.volumeConflict) fieldSources.volume_number = "";
    // An old catalog synopsis can block better provider text during merging.
    // Prefer a clean provider description before asking AI to rewrite it.
    const providerSynopsis = [...found, ...(body.seriesBatch ? [] : mangaEnrichments)]
      .map((result) => professionalSynopsis(result.metadata?.description))
      .find(Boolean);
    metadata.description = providerSynopsis || professionalSynopsis(body.seriesBatch ? base.description : metadata.description);
    if(metadata.description && !found.some(item=>professionalSynopsis(item.metadata?.description))) fieldSources.description="Series overview; verify volume-specific details";
    let inheritedFrom = "";
    if (metadata.series_name && !replacementSchema) {
      let templateQuery = await client
        .from("books")
        .select(
          "title,author,contributors,series_name,format,publisher,imprint,book_type,demographic,themes,age_rating,book_genres(genre)",
        )
        .eq("book_type", metadata.book_type)
        .ilike("series_name", metadata.series_name)
        .order("book_id", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!templateQuery.data && !templateQuery.error)
        templateQuery = await client
          .from("books")
          .select(
            "title,author,contributors,series_name,format,publisher,imprint,book_type,demographic,themes,age_rating,book_genres(genre)",
          )
          .eq("book_type", metadata.book_type)
          .ilike("series_name", metadata.series_name)
          .order("book_id", { ascending: false })
          .limit(1)
          .maybeSingle();
      if (templateQuery.error) throw templateQuery.error;
      const template = templateQuery.data;
      if (template) {
        inheritedFrom = template.title;
        metadata.author ||= template.author || "";
        metadata.book_type =
          metadata.book_type === "Other"
            ? template.book_type || metadata.book_type
            : metadata.book_type;
        metadata.demographic ||= template.demographic || "";
        metadata.themes ||= template.themes || "";
        const localGenres = Array.isArray(template.book_genres)
          ? template.book_genres.map((item) => item.genre)
          : [];
        metadata.genres = normalizeGenreLabels([
          ...metadata.genres.split(","),
          ...localGenres,
        ]).join(", ");
      }
    }

    // Reuse a verified series record in the live replacement schema too.
    // These are series-level fields only; the exact ISBN providers still own
    // publisher, edition date, cover, and volume identity.
    if (metadata.series_name && replacementSchema) {
      const { data: peers, error: templateError } = await replacementClient.from("books")
        .select("title,isbn,series_name,original_title,romanized_title,alternative_titles,themes,demographic,book_type,book_genre,authors(author_firstname,author_lastname)")
        .eq("book_type", metadata.book_type).ilike("series_name", metadata.series_name.replace(/[\\%_]/g, "\\$&")).is("archived_at", null).eq("needs_review", false).order("book_id").limit(20);
      if (templateError) throw templateError;
      const templates = (peers ?? []).map(peer => {const creator=Array.isArray(peer.authors)?peer.authors[0]:peer.authors; return {...peer, alternative_titles:peer.alternative_titles?.join("; ") ?? "", genres:peer.book_genre||"", author:creator?`${creator.author_firstname ?? ""} ${creator.author_lastname ?? ""}`.trim():""};});
      const recovered = recoverSeriesMetadata(metadata, templates);
      if(recovered.applied.length) inheritedFrom = templates[0]?.title || "Verified series";
      for(const key of recovered.applied) fieldSources[key]="Library series consensus";
    }

    let seriesEvidence: SeriesEvidence | undefined;
    if (metadata.series_name && (publisherMetadata?.series || mangaEnrichments.length || existingMetadata?.series) &&
        ["Manga", "Light Novel", "Adult Manga"].includes(metadata.book_type)) {
      seriesEvidence = {
        isbn: metadata.isbn, series_name: metadata.series_name, book_type: metadata.book_type,
      };
      for (const key of sharedSeriesFields) {
        if (!metadata[key]) continue;
        if (fieldSources[key] === "Library series consensus" || existingMetadata ||
            (key === "author" ? publisherMetadata?.authors.length || mangaEnrichments.some(item => item.metadata?.authors.includes(metadata.author))
              : mangaEnrichments.length || (key === "genres" && publisherMetadata?.genres.length))) {
          seriesEvidence[key] = metadata[key];
        }
      }
    }

    let aiConfidence = "";
    let aiFields: Array<keyof FormMetadata> = [];
    let aiUnavailable = false;
    const verifiedChoices = {
      titles: publisherMetadata && !hasJapaneseCharacters(publisherMetadata.title) ? [publisherMetadata.title] : [...new Set([metadata.title, ...found.map(result => toFormMetadata(result.metadata!).title)].filter(value => value && !hasJapaneseCharacters(value)))],
      authors: publisherMetadata?.authors.length ? publisherMetadata.authors.slice(0, 1) : [...new Set([metadata.author, ...found.map(result => result.metadata!.authors.join(", ")), ...mangaEnrichments.map(result => result.metadata!.authors.join(", "))].filter(value => value && !hasJapaneseCharacters(value)))],
      series: [...new Set([metadata.series_name, ...found.map(result => result.metadata!.series), ...mangaEnrichments.map(result => result.metadata!.series)].filter(value => value && !hasJapaneseCharacters(value)))],
    };
    metadata.genres = normalizeGenreLabels(metadata.genres).join(", ");
    const hasPremise = metadata.description.trim().length > 30;
    const needsAiCleanup = hasPremise && (synopsisNeedsEnglish(metadata.description) ||
      (!body.seriesBatch && (!metadata.genres || !metadata.themes)));
    if (metadata.format !== "Digital" && body.useAi !== false && (needsAiCleanup || body.forceAi === true)) {
      try {
        let enrichment = await openRouter(metadata, verifiedChoices, body.forceAi === true);
        if (!enrichment && process.env.CATALOG_GEMINI_FALLBACK === "1") enrichment = await gemini(metadata);
        if (enrichment) {
          aiFields = applyAiSuggestions(metadata, enrichment, verifiedChoices);
          for (const key of aiFields) fieldSources[key] = ["title", "author", "series_name"].includes(key) ? "AI selected from verified sources — review" : "AI suggestion — review required";
          aiConfidence = enrichment.confidence;
        } else aiUnavailable = true;
      } catch {
        aiUnavailable = true;
        /* The deterministic multi-source result remains usable. */
      }
    }
    metadata.description = professionalSynopsis(metadata.description);
    metadata.series_name = cleanSeriesName(metadata.series_name);
    if (synopsisNeedsEnglish(metadata.description)) {
      metadata.description = "";
      aiUnavailable = true;
    }
    if (hasJapaneseCharacters(metadata.series_name) || isMetadataIdentifier(metadata.series_name)) {
      metadata.original_title ||= metadata.series_name;
      metadata.series_name = "";
    }
    if (hasJapaneseCharacters(metadata.romanized_title)) {
      metadata.original_title ||= metadata.romanized_title;
      metadata.romanized_title = "";
    }
    if (hasJapaneseCharacters(metadata.author) || isMetadataIdentifier(metadata.author)) metadata.author = "";
    if (isMetadataIdentifier(metadata.title)) metadata.title = "";
    const untranslatedFields = (["contributors", "themes", "demographic"] as const).filter(key => hasJapaneseCharacters(metadata[key]));
    for (const key of untranslatedFields) metadata[key] = "";
    metadata.genres = normalizeGenreLabels(metadata.genres, 10, [metadata.title, metadata.series_name]).join(", ");
    if (publisherMetadata?.title && !hasJapaneseCharacters(publisherMetadata.title)) metadata.title = publisherMetadata.title;
    else metadata.title = standardCatalogTitle(metadata.title, metadata.series_name, metadata.volume_number, metadata.book_type);
    if (publisherMetadata?.authors[0] && !hasJapaneseCharacters(publisherMetadata.authors[0])) metadata.author = publisherMetadata.authors[0];
    metadata.age_rating = numericAgeRating(metadata.age_rating);
// Validate covers before calculating review fields. A provider placeholder
    // must be treated as missing, so the UI can offer title search or upload.
    let coverCandidates = await validatedCoverUrls([...normalized.coverUrls,
      `https://images.randomhouse.com/cover/${canonicalIsbn}`,
      `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(normalized.isbn13)}-L.jpg?default=false`]);
    if (!coverCandidates.length) {
      const recovered = await archiveEdition(canonicalIsbn);
      if (recovered) coverCandidates = await validatedCoverUrls(recovered.coverUrls);
    }
    metadata.cover_image_url = coverCandidates[0] ?? "";
    fieldSources.cover_image_url = coverCandidates.length ? (fieldSources.cover_image_url || sources[0]) : "";

    const missing = [
      ["English title", metadata.title],
      ["author", metadata.author],
      ["series", metadata.series_name],
      ["volume", metadata.volume_number],
      ["publisher", metadata.publisher],
      ["imprint", metadata.imprint],
      ["contributors", metadata.contributors],
      ["original title", metadata.original_title],
      ["romanized title", metadata.romanized_title],
      ["themes", metadata.themes],
      ["demographic", metadata.demographic],
      ["age rating", metadata.age_rating],
      ["synopsis", metadata.description],
      ["cover", metadata.cover_image_url],
    ]
      .filter(([, value]) => !value)
      .map(([name]) => name);
    const reviewFields = [
      ...[["English title", metadata.title], ["author", metadata.author], ["genres", metadata.genres], ["age rating", metadata.age_rating]].filter(([, value]) => !value).map(([name]) => name),
      ...(metadata.series_name && !metadata.volume_number ? ["volume"] : []),
      ...(metadata.volume_number && !metadata.series_name ? ["series"] : []),
      ...untranslatedFields.map(key => formFieldNames[key] || key),
      ...(!metadata.description ? ["synopsis"] : []),
      ...(["Other", ""].includes(metadata.book_type) ? ["material type"] : []),
      ...(initialIdentity.volumeConflict ? ["conflicting volume"] : []),
      ...aiFields.filter(key => ["title", "author", "series_name", "volume_number", "book_type", "genres", "age_rating"].includes(key)).map(key => formFieldNames[key] || key.replace("_", " ")),
    ];
    const warnings = ["Review edition-specific details before saving."];
    if (initialIdentity.volumeConflict) warnings.push("Exact-ISBN sources disagree on the volume number. Check the printed book and enter it manually.");
    if (!metadata.title) warnings.push("An official English edition title could not be verified. Enter it from the printed book before saving.");
    if (normalized.collectedVolumeRange)
      warnings.push(
        `This omnibus collects original volumes ${normalized.collectedVolumeRange}; the Volume field uses omnibus number ${metadata.volume_number}.`,
      );
    if (inheritedFrom)
      warnings.push(
        `Stable catalogue fields were inherited from "${inheritedFrom}".`,
      );
    if (aiConfidence)
      warnings.push(
        `AI suggested supported metadata (${aiConfidence} confidence).`,
      );
    if (aiUnavailable) warnings.push("AI cleanup was unavailable. Source metadata was kept; review any missing required fields.");
    if (missing.length)
      warnings.push(
        `Still unavailable from reliable sources: ${missing.join(", ")}.`,
      );
    return NextResponse.json({
      source: existingBookId ? "catalog" : "isbn",
      existingBookId,
      warnings,
      metadata, seriesEvidence,
      sources: [...new Set(sources)], fieldSources, aiFields,
      reviewFields: [...new Set(reviewFields)], usable: Boolean(metadata.title && metadata.author),
      coverCandidates,
    });
  } catch (error) {
    // Keep database/provider details in server logs. They can expose implementation
    // details and do not help an administrator recover from a failed lookup.
    console.error("Catalog ISBN lookup failed", error);
    return NextResponse.json(
      { error: "The ISBN lookup failed. Please try again." },
      { status: 500 },
    );
  }
}
