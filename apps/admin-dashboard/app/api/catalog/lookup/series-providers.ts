import {catalogProviderFetch} from '../../../../lib/catalog-provider-fetch.ts';
import {type BookMetadata,aniListAdapter,jikanAdapter,titleMatches,sameAdaptation} from './metadata.ts';
type SourceResult={metadata:BookMetadata|null;source:string;status:number;rejectedReason?:string};
export async function aniList(
  search: string,
  base: BookMetadata,
): Promise<SourceResult> {
  const query = `query ($search: String!) {
    Page(page: 1, perPage: 5) {
      media(search: $search, type: MANGA, isAdult: false, sort: SEARCH_MATCH) {
        title { english romaji native }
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
  const media = result.data?.Page?.media?.find((item) => {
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
    return titleMatches(search, candidates) && sameAdaptation(base, aniListAdapter(item, base));
  });
  return {
    metadata: media ? aniListAdapter(media, base) : null,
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
  const manga = result.data?.find((item) => {
    const titleObjects = Array.isArray(item.titles)
      ? (item.titles as Array<Record<string, unknown>>)
      : [];
    const candidates = [
      item.title,
      item.title_english,
      item.title_japanese,
      ...titleObjects.map((title) => title.title),
    ].map(String);
    return titleMatches(search, candidates) && sameAdaptation(base, jikanAdapter(item, base));
  });
  return {
    metadata: manga ? jikanAdapter(manga, base) : null,
    source: "Jikan", status: response.status,
    rejectedReason: manga ? undefined : "Normalized title did not match",
  };
}

