import {catalogProviderFetch} from '../../../../lib/catalog-provider-fetch.ts';
import {type BookMetadata,aniListAdapter,jikanAdapter,titleMatches,sameAdaptation} from './metadata.ts';
type SourceResult={metadata:BookMetadata|null;source:string;status:number;rejectedReason?:string};

const nameKey = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export function creatorCorroborates(base: BookMetadata, candidate: BookMetadata) {
  const credits = [...candidate.authors, ...candidate.contributors.filter(value => /\((?:story|story & art|original creator|author)\)$/i.test(value)).map(value => value.replace(/\s*\([^()]+\)$/, ''))];
  return base.authors.some(author => [...credits, ...(candidate.creatorNames ?? []).map(creator => creator.native)]
    .some(credit => nameKey(author) === nameKey(credit)));
}

export function verifiedJapaneseNames(base: BookMetadata, matches: SourceResult[]) {
  const verified = matches.filter(({ metadata }) => metadata && sameAdaptation(base, metadata) &&
    titleMatches(base.series || base.title, [metadata.originalTitle]) && creatorCorroborates(base, metadata));
  const agreed = (choices: Array<{ value: string; source: string }>) => {
    const latin = choices.filter(({ value }) => /\p{Script=Latin}/u.test(value) && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(value));
    return latin.length && new Set(latin.map(({ value }) => nameKey(value))).size === 1 ? latin[0] : undefined;
  };
  return {
    title: agreed(verified.map(({ metadata, source }) => ({ value: metadata!.romanizedTitle, source }))),
    author: base.authors.length === 1 ? agreed(verified.flatMap(({ metadata, source }) =>
      (metadata!.creatorNames ?? []).filter(({ native }) => nameKey(native) === nameKey(base.authors[0]))
        .map(({ latin }) => ({ value: latin, source })))) : undefined,
  };
}
function compatible(base: BookMetadata, candidate: BookMetadata) {
  if (sameAdaptation(base, candidate)) return !base.authors.length || !candidate.authors.length || creatorCorroborates(base, candidate);
  return ['', 'Other'].includes(base.bookType) && creatorCorroborates(base, candidate);
}
export function corroboratedAdaptation(base: BookMetadata, matches: SourceResult[]) {
  if (!['', 'Other'].includes(base.bookType)) return base.bookType;
  const verified = matches.filter(item => item.metadata && creatorCorroborates(base, item.metadata));
  const types = new Set(verified.map(item => item.metadata!.bookType));
  return new Set(verified.map(item => item.source)).size >= 2 && types.size === 1 ? [...types][0] : base.bookType;
}
export async function aniList(
  search: string,
  base: BookMetadata,
): Promise<SourceResult> {
  const query = `query ($search: String!) {
    Page(page: 1, perPage: 5) {
      media(search: $search, type: MANGA, isAdult: false, sort: SEARCH_MATCH) {
        id title { english romaji native }
        synonyms
        format
        description(asHtml: false)
        genres
        tags { name rank isMediaSpoiler }
        coverImage { extraLarge large }
        staff(perPage: 10, sort: RELEVANCE) {
          edges { role node { name { full native } } }
        }
      }
    }
  }`;
  const response = await catalogProviderFetch("https://graphql.anilist.co", {
    cacheResponse: false,
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query, variables: { search } }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return { metadata: null, source: "AniList", status: response.status, rejectedReason: `HTTP ${response.status}` };
  const result = (await response.json()) as {
    data?: { Page?: { media?: Array<Record<string, unknown>> } };
  };
  const matches = result.data?.Page?.media?.filter((item) => {
    if (!['MANGA', 'NOVEL'].includes(String(item.format))) return false;
    const title =
      item.title && typeof item.title === "object"
        ? (item.title as Record<string, unknown>)
        : {};
    const candidates = [
      title.english,
      title.romaji,
      title.native,
      ...(Array.isArray(item.synonyms) ? item.synonyms : []),
    ].map(String);
    return titleMatches(search, candidates) && compatible(base, aniListAdapter(item, base));
  }) ?? [];
  const media = matches.length === 1 ? matches[0] : undefined;
  const metadata = media ? aniListAdapter(media, base) : null;
  if (metadata && media?.id) metadata.sourceUrl = `https://anilist.co/manga/${media.id}`;
  return {
    metadata,
    source: "AniList", status: response.status,
    rejectedReason: media ? undefined : "Normalized title did not match",
  };
}

export async function jikan(
  search: string,
  base: BookMetadata,
): Promise<SourceResult> {
  const url = new URL("https://api.jikan.moe/v4/manga");
  url.searchParams.set("q", search);
  url.searchParams.set("limit", "5");
  url.searchParams.set("sfw", "true");
  const response = await catalogProviderFetch(url, {
    signal: AbortSignal.timeout(8000),
    next: { revalidate: 604800 },
  });
  if (!response.ok) return { metadata: null, source: "Jikan", status: response.status, rejectedReason: `HTTP ${response.status}` };
  const result = (await response.json()) as {
    data?: Array<Record<string, unknown>>;
  };
  const matches = result.data?.filter((item) => {
    if (!/^(?:manga|novel|light novel|one-shot)$/i.test(String(item.type))) return false;
    const titleObjects = Array.isArray(item.titles)
      ? (item.titles as Array<Record<string, unknown>>)
      : [];
    const candidates = [
      item.title,
      item.title_english,
      item.title_japanese,
      ...titleObjects.map((title) => title.title),
    ].map(String);
    return titleMatches(search, candidates) && compatible(base, jikanAdapter(item, base));
  }) ?? [];
  const manga = matches.length === 1 ? matches[0] : undefined;
  const metadata = manga ? jikanAdapter(manga, base) : null;
  if (metadata && manga?.mal_id) metadata.sourceUrl = `https://myanimelist.net/manga/${manga.mal_id}`;
  return {
    metadata,
    source: "Jikan", status: response.status,
    rejectedReason: manga ? undefined : "Normalized title did not match",
  };
}

export async function discoverSeries(base: BookMetadata, titles: string[]) {
  const aliases: string[] = [];
  for (const title of titles.map(value => value.trim()).filter(Boolean)) {
    if (!titleMatches(title, aliases)) aliases.push(title);
    if (aliases.length === 2) break;
  }
  const find = async (lookup: typeof aniList) => {
    for (const title of aliases) {
      try {
        const result = await lookup(title, base);
        if (result.metadata || result.status >= 429) return result;
      } catch { return null; }
    }
    return null;
  };
  // Unknown material needs independent corroboration. Avoid spending both
  // provider quotas when the first source has no compatible creator match.
  const unknown = ['', 'Other'].includes(base.bookType);
  const first = unknown ? await find(jikan) : null;
  const results = unknown
    ? first?.metadata ? [first, await find(aniList)] : []
    : await Promise.all([find(aniList), find(jikan)]);
  const matches = results.filter((item): item is SourceResult => !!item?.metadata);
  const bookType = corroboratedAdaptation(base, matches);
  return { bookType, matches: matches.filter(item => item.metadata?.bookType === bookType) };
}

