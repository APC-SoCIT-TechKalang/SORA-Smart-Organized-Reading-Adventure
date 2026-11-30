import { standardCatalogTitle } from "../../../../lib/catalog-title.ts";
import { cleanSeriesName, cleanVolumeMarkers } from '../../../../../../shared/catalog-identity.ts';
import { normalizeGenreLabels, catalogFacets } from "../../../../../../shared/catalog-genres.ts";
import { isNonphysicalEditionFormat } from "../../../../../../shared/catalog-format.ts";
export { isMetadataIdentifier, normalizeGenreLabels } from "../../../../../../shared/catalog-genres.ts";
export type BookMetadata = {
  isbn10: string;
  isbn13: string;
  title: string;
  officialEdition?: boolean;
  ancillaryProduct?: boolean;
  sourceUrl?: string;
  titleReading?: string;
  authorReading?: string;
  creatorNames?: Array<{ native: string; latin: string }>;
  /** Unmerged official records retain field evidence after publisher recovery. */
  editionSources?: BookMetadata[];
  /** Explicit, ISBN-scoped labels retained from the edition page. */
  editionLabels?: Partial<Record<keyof FormMetadata, string[]>>;
  binding?: string;
  originalTitle: string;
  romanizedTitle: string;
  alternativeTitles?: string[];
  series: string;
  volume: string;
  collectedVolumeRange: string;
  authors: string[];
  publisher: string;
  publicationDate: string;
  imprint: string;
  contributors: string[];
  genres: string[];
  themes: string[];
  demographic: string;
  ageRating: string;
  bookType: string;
  format: string;
  description: string;
  coverUrls: string[];
};

export type FormMetadata = {
  title: string;
  binding?: string;
  original_title: string;
  romanized_title: string;
  alternative_titles?: string;
  author: string;
  contributors: string;
  series_name: string;
  volume_number: string;
  isbn: string;
  publisher: string;
  publication_date: string;
  imprint: string;
  format: string;
  book_type: string;
  demographic: string;
  age_rating: string;
  themes: string;
  description: string;
  cover_image_url: string;
  genres: string;
};

type RecordValue = Record<string, unknown>;

const nonGenrePatterns = [
  /best[ -]?seller/i, /new york times/i, /nyt:/i, /protected daisy/i,
  /accessible book/i, /juvenile literature/i, /translations into/i,
  /comic books, strips/i, /fiction$/i,
];

export function sameAdaptation(base: BookMetadata, candidate: BookMetadata) { return ["Manga", "Light Novel", "Adult Manga", "Comic"].includes(base.bookType) && base.bookType === candidate.bookType; }

export function normalizeIsbn(value: string) {
  return value.toUpperCase().replace(/[^0-9X]/g, "");
}

export function completeIsbn13(value: string) {
  const digits = normalizeIsbn(value);
  if (!/^97[89]\d{9}$/.test(digits)) return digits;
  const sum = digits.split("").reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
  return `${digits}${(10 - (sum % 10)) % 10}`;
}

export function validIsbn(value: string) {
  const normalized = normalizeIsbn(value);
  if (/^97[89]\d{10}$/.test(normalized)) {
    const sum = normalized.slice(0, 12).split("").reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
    return (10 - (sum % 10)) % 10 === Number(normalized[12]);
  }
  if (/^\d{9}[\dX]$/.test(normalized)) {
    const sum = normalized.split("").reduce((total, digit, index) => total + (digit === "X" ? 10 : Number(digit)) * (10 - index), 0);
    return sum % 11 === 0;
  }
  return false;
}

export function catalogFailure(
  attempts: Array<{ status: number; failed: boolean; retrySeconds?: number }>,
  foundCount: number,
) {
  if (foundCount) return null;
  const limited = attempts.filter(attempt => attempt.status === 429);
  if (limited.length) {
    const retryAfterSeconds = Math.max(...limited.map(attempt => attempt.retrySeconds ?? 30));
    return { status: 429, retryAfterSeconds, error: `A book information service is temporarily limiting requests. Retry in ${retryAfterSeconds} seconds.` };
  }
  if (attempts.length > 0 && attempts.every((attempt) => attempt.failed)) return { status: 503, error: "Catalog services are temporarily unavailable. Retry the lookup in a moment." };
  return { status: 404, error: "No catalog metadata was found for this ISBN. You may search by title explicitly or enter the volume manually." };
}

export function isbn13(value: string) {
  const normalized = normalizeIsbn(value);
  if (normalized.length === 13) return normalized;
  const base = `978${normalized.slice(0, 9)}`;
  const sum = base.split("").reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
  return `${base}${(10 - (sum % 10)) % 10}`;
}

export function sameIsbn(value: string, expected: string) {
  return validIsbn(value) && isbn13(value) === isbn13(expected);
}

function isbn10FromIdentifiers(identifiers: Array<{type?: string; identifier?: string}>) {
  return identifiers.find(item => item.type === "ISBN_10")?.identifier ?? "";
}

export function emptyBookMetadata(isbn: string): BookMetadata {
  const normalized = normalizeIsbn(isbn);
  return {
    isbn10: normalized.length === 10 ? normalized : "",
    isbn13: normalized.length === 13 ? normalized : isbn13(normalized),
    title: "", originalTitle: "", romanizedTitle: "", series: "", volume: "",
    collectedVolumeRange: "", authors: [], publisher: "", imprint: "", contributors: [],
    genres: [], themes: [], demographic: "", ageRating: "", bookType: "", format: "Physical", publicationDate: "",
    description: "", coverUrls: [],
  };
}

export function parseEditionTitle(title: string) {
  title = cleanVolumeMarkers(title);
  const normalized = title.replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();
  const range = normalized.match(/\(\s*vol(?:ume)?s?\.?\s*(\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?)\s*\)/i)?.[1]?.replace(/\s/g, "") ?? "";
  const omnibus = normalized.match(/^(.*?)[\s,:-]+omnibus(?:\s+(?:vol(?:ume)?\.?\s*)?)?\s*(\d+(?:\.\d+)?)\b/i);
  if (omnibus) return { series: omnibus[1].trim(), volume: omnibus[2], collectedVolumeRange: range };
  // ISBN providers often put the volume before an edition subtitle.
  const numberedSubtitle = normalized.match(/^(.*?)[,\s-]+(\d+(?:\.\d+)?)\s*:\s*\S/);
  if (numberedSubtitle && Number(numberedSubtitle[2]) < 1900)
    return { series: cleanSeriesName(numberedSubtitle[1]), volume: numberedSubtitle[2], collectedVolumeRange: range };
  const explicit = normalized.match(/^(.*?)(?:[,.\s:-]+(?:vol(?:ume)?\.?|book)\s*#?\s*)(\d+(?:\.\d+)?)\b/i);
  if (explicit) return { series: cleanSeriesName(explicit[1].replace(/[(:\s-]+$/, "").trim()), volume: explicit[2], collectedVolumeRange: range };
  const japanese = normalized.match(/^(.*?)\s*第?(\d+)巻$/u);
  if (japanese) return { series: japanese[1].trim(), volume: String(Number(japanese[2])), collectedVolumeRange: range };
  if (/\b(?:no\.|chapter|edition|part)\s*\d+$/i.test(normalized)) return { series: "", volume: "", collectedVolumeRange: range };
  const ending = normalized.match(/^(.*?)[,\s-]+(\d+(?:\.\d+)?)$/);
  if (ending && Number(ending[2]) >= 1900) return { series: "", volume: "", collectedVolumeRange: range };
  return { series: ending?.[1]?.trim() ?? "", volume: ending?.[2] ?? "", collectedVolumeRange: range };
}

function structuredVolume(info: RecordValue) {
  for (const value of [info.volume_number, info.volumeNumber, info.volume, info.number]) {
    if (typeof value !== "number" && typeof value !== "string") continue;
    const match = String(value).trim().match(/^(?:vol(?:ume)?\.?\s*)?(\d+(?:\.\d+)?)$/i);
    if (match) return match[1];
  }
  return "";
}

function editionParts(title: string, subtitle: string, info: RecordValue) {
  const fullTitle = subtitle && !title.toLocaleLowerCase().includes(subtitle.toLocaleLowerCase()) ? `${title}: ${subtitle}` : title;
  const titleParts = parseEditionTitle(fullTitle);
  const seriesValues = typeof info.series === "string" ? [info.series] : strings(info.series);
  const seriesParts = seriesValues.map(parseEditionTitle).find(part => part.volume);
  const evidence = [titleParts.volume, seriesParts?.volume ?? "", structuredVolume(info)].filter(Boolean);
  return {
    fullTitle,
    series: seriesParts?.series || seriesValues.find(Boolean) || titleParts.series || "",
    volume: new Set(evidence).size > 1 ? "" : evidence[0] ?? "",
    range: titleParts.collectedVolumeRange,
  };
}

export function hasJapaneseCharacters(value: string) {
  return /[\u3040-\u30ff\u3400-\u9fff]/u.test(value);
}

// Only exact-ISBN providers can establish an edition's volume. A manga
// service may supply its official English series name after alias matching.
export function resolveEditionIdentity(primary: BookMetadata, exactMatches: BookMetadata[], englishSeries = "", romanizedSeries = "") {
  const matches = [primary, ...exactMatches];
  const volumes = [...new Set(matches.map(item => /^\d+(?:\.\d+)?$/.test(item.volume) ? String(Number(item.volume)) : item.volume).filter(Boolean))];
  const volumeConflict = volumes.length > 1;
  const volume = volumeConflict ? "" : volumes[0] ?? "";
  const englishEdition = matches.find(item => item.title && !hasJapaneseCharacters(item.title));
  const result = { ...primary, volume };
  if (englishEdition && (!primary.title || hasJapaneseCharacters(primary.title))) {
    result.title = englishEdition.title;
    result.series = englishEdition.series || result.series;
  } else if (!primary.officialEdition && englishSeries && !hasJapaneseCharacters(englishSeries) &&
    (hasJapaneseCharacters(result.title) || (romanizedSeries && titleMatches(result.series || result.title, [romanizedSeries]) && !titleMatches(result.series || result.title, [englishSeries])))) {
    const officialEdition = exactMatches.find(item =>
      !hasJapaneseCharacters(item.title) && item.title.toLocaleLowerCase().startsWith(englishSeries.toLocaleLowerCase()));
    result.title = officialEdition?.title || (volume ? `${englishSeries} ${volume}` : englishSeries);
    result.series = englishSeries;
  }
  if (englishSeries && result.series && titleMatches(result.series, [englishSeries])) result.series = englishSeries;
  return { metadata: result, volumeConflict, usedEnglishFallback: result.title !== primary.title };
}

function strings(value: unknown) {
  return Array.isArray(value) ? value.map(String).map(item => item.trim()).filter(Boolean) : [];
}

export function cleanHtml(value: unknown) {
  return String(value ?? "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&ndash;|&mdash;/g, " - ").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/\s+/g, " ").trim();
}

export function professionalSynopsis(value: unknown) {
  const cleaned = cleanHtml(value)
    .replace(/\s*\((?:Source|Sources|Publisher|Reference|Citation)\s*:[^)]*\)/gi, "")
    .replace(/\s*\bNote\s*:\s*(?:Winner|Nominated|Awarded|Recipient)[^.?!]*(?:[.!?]|$)/gi, "")
    .replace(/[*_#`]/g, "").replace(/\s*[\r\n]+\s*/g, " ").slice(0, 1600).trim();
  return /\b(?:lmao|lol|idk|tbh|wtf|yeah thats|mr mad guy)\b/i.test(cleaned) ? "" : cleaned;
}

export function numericAgeRating(value: unknown) {
  const match = String(value ?? "").match(/\b(\d{1,2})\b/);
  if (!match) return "";
  const age = Number(match[1]);
  return age >= 0 && age <= 21 ? String(age) : "";
}

export function suggestedAgeRating(metadata: BookMetadata) {
  const evidence = `${metadata.bookType} ${metadata.demographic} ${metadata.genres.join(" ")} ${metadata.themes.join(" ")}`.toLocaleLowerCase();
  if (/adult manga|hentai|erotica/.test(evidence)) return "18";
  if (/seinen|josei|adult|horror/.test(evidence)) return "16";
  if (/children|kids|kodomo/.test(evidence)) return "8";
  if (/shonen|shounen|shojo|shoujo|young adult|teen|manga|light novel/.test(evidence)) return "13";
  return "";
}

export function cleanLabels(values: string[], limit = 10) {
  const seen = new Set<string>();
  return values.map(item => item.trim()).filter(item => {
    const key = item.toLocaleLowerCase();
    if (!item || item.length > 60 || seen.has(key) || nonGenrePatterns.some(pattern => pattern.test(item))) return false;
    seen.add(key);
    return true;
  }).slice(0, limit);
}

function cleanUrls(values: string[]) {
  return [...new Set(values.map(value => value.replace(/^http:/, "https:")).filter(value => /^https:\/\//i.test(value)))];
}

function coverDimensions(bytes: Uint8Array, type: string) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (type.includes("png") && bytes.length >= 24)
    return { width: view.getUint32(16), height: view.getUint32(20) };
  if (type.includes("gif") && bytes.length >= 10)
    return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
  if (type.includes("webp") && bytes.length >= 30) {
    const chunk = String.fromCharCode(...bytes.slice(12, 16));
    if (chunk === "VP8X") return { width: 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16), height: 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16) };
    if (chunk === "VP8 ") return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
    if (chunk === "VP8L" && bytes[20] === 0x2f) return { width: 1 + (view.getUint32(21, true) & 0x3fff), height: 1 + ((view.getUint32(21, true) >> 14) & 0x3fff) };
  }
  if ((type.includes("jpeg") || type.includes("jpg")) && bytes.length >= 4) {
    let offset = 2;
    while (offset + 8 < bytes.length) {
      if (bytes[offset] !== 0xff) { offset += 1; continue; }
      const marker = bytes[offset + 1];
      if (marker >= 0xc0 && marker <= 0xc3)
        return { width: view.getUint16(offset + 7), height: view.getUint16(offset + 5) };
      const length = view.getUint16(offset + 2);
      if (length < 2) break;
      offset += length + 2;
    }
  }
  return null;
}

const checkedCovers = new Map<string, { value: string; expires: number }>();
export async function validateCoverUrl(
  url: string,
  request: typeof fetch = fetch,
  portrait = false,
) {
  if (!/^https:\/\//i.test(url)) return "";
  const cacheKey = portrait ? `portrait:${url}` : url;
  const cached = request === fetch ? checkedCovers.get(cacheKey) : undefined;
  if (cached && cached.expires > Date.now()) return cached.value;
  if (/(?:no[-_ ]?(?:image|cover|photo)|image[-_ ]?(?:unavailable|not[-_ ]?found)|placeholder|default[-_ ]?(?:book|cover))/i.test(url)) return "";
  try {
    const response = await request(url, {
      method: "GET", headers: { Range: "bytes=0-65535" }, redirect: "follow",
      signal: AbortSignal.timeout(5000), cache: "no-store",
    });
    const type = response.headers.get("content-type") || "";
    if (!response.ok || !type.toLowerCase().startsWith("image/")) {
      await response.body?.cancel();
      return "";
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    const dimensions = coverDimensions(bytes, type.toLowerCase());
    const valid = bytes.length >= 512 && dimensions && dimensions.width >= 120 && dimensions.height >= 160 &&
      (!portrait || dimensions.height > dimensions.width);
    const value = valid ? response.url || url : "";
    if (request === fetch) {
      if (checkedCovers.size >= 1000) checkedCovers.delete(checkedCovers.keys().next().value as string);
      checkedCovers.set(cacheKey, { value, expires: Date.now() + (value ? 3600000 : 30000) });
    }
    return value;
  } catch { return ""; }
}

export function googleAdapter(info: RecordValue, requestedIsbn: string): BookMetadata {
  const result = emptyBookMetadata(requestedIsbn);
  const title = String(info.title ?? "");
  const subtitle = String(info.subtitle ?? "");
  const parts = editionParts(title, subtitle, info);
  const identifiers = Array.isArray(info.industryIdentifiers) ? info.industryIdentifiers as Array<{type?: string; identifier?: string}> : [];
  const images = info.imageLinks && typeof info.imageLinks === "object" ? info.imageLinks as Record<string, string> : {};
  result.isbn10 = isbn10FromIdentifiers(identifiers);
  result.title = parts.fullTitle;
  result.series = parts.series;
  result.volume = parts.volume;
  result.collectedVolumeRange = parts.range;
  result.authors = strings(info.authors);
  result.publisher = String(info.publisher ?? "");
  result.publicationDate = String(info.publishedDate ?? "");
  result.genres = normalizeGenreLabels(strings(info.categories));
  result.description = cleanHtml(info.description);
  result.coverUrls = cleanUrls([images.extraLarge, images.large, images.medium, images.thumbnail, images.smallThumbnail].filter(Boolean));
  result.bookType = inferBookType(result);
  return result;
}

export function openLibraryAdapter(info: RecordValue, requestedIsbn: string, description = ""): BookMetadata {
  const result = emptyBookMetadata(requestedIsbn);
  const title = String(info.title ?? "");
  const subtitle = String(info.subtitle ?? "");
  const parts = editionParts(title, subtitle, info);
  const coverId = typeof info.cover_i === "number" ? info.cover_i : Array.isArray(info.covers) && typeof info.covers[0] === "number" ? info.covers[0] : null;
  const identifiers = [...strings(info.isbn), ...strings(info.isbn_10), ...strings(info.isbn_13)];
  result.isbn10 = identifiers.find(value => normalizeIsbn(value).length === 10) ?? "";
  result.title = parts.fullTitle;
  result.series = parts.series;
  result.volume = parts.volume;
  result.collectedVolumeRange = parts.range;
  result.authors = strings(info.author_name);
  result.publisher = [...strings(info.publisher), ...strings(info.publishers)][0] ?? "";
  result.publicationDate = typeof info.publish_date === "string" ? info.publish_date : strings(info.publish_date)[0] ?? String(info.first_publish_year ?? "");
  const physicalFormat = String(info.physical_format ?? "").trim();
  if (isNonphysicalEditionFormat(physicalFormat)) result.format = "Digital";
  else if (/\b(?:paperback|softcover)\b/i.test(physicalFormat)) result.binding = "Paperback";
  else if (/\b(?:hardcover|hardback)\b/i.test(physicalFormat)) result.binding = "Hardcover";
  result.genres = normalizeGenreLabels([...strings(info.subject), ...strings(info.subjects)]);
  result.description = cleanHtml(description);
  result.coverUrls = cleanUrls([
    coverId ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg?default=false` : "",
    `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(result.isbn13)}-L.jpg?default=false`,
  ]);
  result.bookType = inferBookType(result);
  return result;
}

export function aniListAdapter(info: RecordValue, base: BookMetadata): BookMetadata {
  const result = emptyBookMetadata(base.isbn13);
  const title = info.title && typeof info.title === "object" ? info.title as RecordValue : {};
  const cover = info.coverImage && typeof info.coverImage === "object" ? info.coverImage as RecordValue : {};
  const tags = Array.isArray(info.tags) ? info.tags as RecordValue[] : [];
  const demographicTag = tags.find(tag => !tag.isMediaSpoiler && /^(shounen|shoujo|seinen|josei)$/i.test(String(tag.name ?? "")));
  const staff = info.staff && typeof info.staff === "object" ? info.staff as RecordValue : {};
  const edges = Array.isArray(staff.edges) ? staff.edges as RecordValue[] : [];
  result.originalTitle = String(title.native ?? "");
  result.romanizedTitle = String(title.romaji ?? "");
  result.alternativeTitles = strings(info.synonyms);
  result.series = String(title.english ?? "");
  result.genres = normalizeGenreLabels(strings(info.genres));
  result.themes = cleanLabels(tags.filter(tag => Number(tag.rank ?? 0) >= 60 && !tag.isMediaSpoiler && tag !== demographicTag)
    .map(tag => String(tag.name ?? "")), 8);
  result.demographic = normalizeDemographic(String(demographicTag?.name ?? ""));
  result.contributors = edges.slice(0, 8).map(edge => {
    const node = edge.node && typeof edge.node === "object" ? edge.node as RecordValue : {};
    const name = node.name && typeof node.name === "object" ? node.name as RecordValue : {};
    const displayName = String(name.full ?? name.native ?? "");
    const role = String(edge.role ?? "Contributor");
    if (/^(?:story|story (?:&|and) art|original creator|author)$/i.test(role) && typeof name.native === 'string' && typeof name.full === 'string') {
      (result.creatorNames ??= []).push({ native: name.native, latin: name.full });
    }
    return displayName ? `${displayName} (${role})` : "";
  }).filter(Boolean);
  result.description = cleanHtml(info.description);
  result.coverUrls = cleanUrls([String(cover.extraLarge ?? ""), String(cover.large ?? "")]);
  result.bookType = info.format === "NOVEL" ? "Light Novel" : "Manga";
  return result;
}

export function jikanAdapter(info: RecordValue, base: BookMetadata): BookMetadata {
  const result = emptyBookMetadata(base.isbn13);
  const images = info.images && typeof info.images === "object" ? info.images as RecordValue : {};
  const jpg = images.jpg && typeof images.jpg === "object" ? images.jpg as RecordValue : {};
  const authors = Array.isArray(info.authors) ? info.authors as RecordValue[] : [];
  result.originalTitle = String(info.title_japanese ?? "");
  result.romanizedTitle = String(info.title ?? "");
  result.alternativeTitles = (Array.isArray(info.titles) ? info.titles as RecordValue[] : []).filter(title => title.type === "Synonym").map(title => String(title.title ?? ""));
  result.series = String(info.title_english ?? "");
  const primaryCreators = authors.filter(author => /\b(?:story|author|original|creator|mangaka)\b/i.test(String(author.type ?? "")));
  const eligibleCreators = primaryCreators.length ? primaryCreators : authors.filter(author =>
    !/\b(?:art|illustrat|translat|editor|letterer|typesetter)\b/i.test(String(author.type ?? "")));
  result.authors = eligibleCreators.map(author => String(author.name ?? "").trim().replace(/^([^,]+),\s*([^,]+)$/, "$2 $1")).filter(Boolean);
  result.contributors = authors.map(author => {
    const name = String(author.name ?? "").trim().replace(/^([^,]+),\s*([^,]+)$/, "$2 $1");
    const role = String(author.type ?? "Creator");
    return name ? `${name} (${role})` : "";
  }).filter(Boolean);
  result.genres = normalizeGenreLabels((Array.isArray(info.genres) ? info.genres as RecordValue[] : []).map(item => String(item.name ?? "")));
  result.themes = cleanLabels((Array.isArray(info.themes) ? info.themes as RecordValue[] : []).map(item => String(item.name ?? "")));
  result.demographic = normalizeDemographic((Array.isArray(info.demographics) ? info.demographics as RecordValue[] : []).map(item => String(item.name ?? ""))[0] ?? "");
  result.description = cleanHtml(info.synopsis);
  result.coverUrls = cleanUrls([String(jpg.large_image_url ?? ""), String(jpg.image_url ?? "")]);
  result.bookType = /light novel|novel/i.test(String(info.type ?? "")) ? "Light Novel" : "Manga";
  return result;
}

function normalizeDemographic(value: string) {
  const normalized = value.toLocaleLowerCase();
  if (normalized === "shounen" || normalized === "shonen") return "Shonen";
  if (normalized === "shoujo" || normalized === "shojo") return "Shojo";
  if (normalized === "seinen") return "Seinen";
  if (normalized === "josei") return "Josei";
  return value;
}

export function mergeMetadata(primary: BookMetadata, ...fallbacks: BookMetadata[]) {
  const result: BookMetadata = { ...primary, authors: [...primary.authors], contributors: [...primary.contributors], genres: [...primary.genres], themes: [...primary.themes], coverUrls: [...primary.coverUrls] };
  const productionCredits = result.authors.filter(name => /\b(translator|editor|letterer|typesetter)\b/i.test(name));
  result.authors = result.authors.filter(name => !productionCredits.includes(name));
  result.contributors = cleanLabels([...result.contributors, ...productionCredits]);
  const scalarKeys: Array<keyof BookMetadata> = ["isbn10", "isbn13", "title", "originalTitle", "romanizedTitle", "series", "volume", "collectedVolumeRange", "publisher", "publicationDate", "imprint", "demographic", "ageRating", "bookType", "format", "description"];
  for (const fallback of fallbacks) {
    if (result.bookType === "Light Novel" && ["Manga", "Comic", "Adult Manga"].includes(fallback.bookType) || fallback.bookType === "Light Novel" && ["Manga", "Comic", "Adult Manga"].includes(result.bookType)) continue;
    for (const key of scalarKeys) if (!result[key] && fallback[key]) (result[key] as string) = fallback[key] as string;
    if ((!result.bookType || result.bookType === 'Other') && fallback.bookType && fallback.bookType !== 'Other') result.bookType = fallback.bookType;
    if (!result.authors.length) result.authors = cleanLabels(fallback.authors);
    if (!primary.officialEdition || !primary.contributors.length)
      result.contributors = cleanLabels([...result.contributors, ...fallback.contributors]);
    if (!primary.officialEdition && fallback.format === "Digital") result.format = "Digital";
    if (!result.binding && sameIsbn(result.isbn13, fallback.isbn13)) result.binding = fallback.binding;
    if (fallback.officialEdition && sameIsbn(result.isbn13, fallback.isbn13)) {
      result.editionLabels = { ...result.editionLabels, age_rating: [...new Set([...(result.editionLabels?.age_rating ?? []), ...(fallback.editionLabels?.age_rating ?? [])])] };
      if (fallback.format === 'Digital') result.format = 'Digital';
    }
    if (fallback.alternativeTitles?.length) result.alternativeTitles = [...(result.alternativeTitles ?? []), ...fallback.alternativeTitles];
    result.genres = normalizeGenreLabels([...result.genres, ...fallback.genres]);
    result.themes = cleanLabels([...result.themes, ...fallback.themes]);
    result.coverUrls = cleanUrls([...result.coverUrls, ...fallback.coverUrls]);
  }
  result.bookType ||= inferBookType(result) || "Other";
  return result;
}

// Manga services do not identify a physical ISBN edition. Enrich only
// classification and series aliases after a normalized-title match; physical
// edition facts and covers remain owned by Google Books/Open Library.
export function mergeMangaEnrichment(primary: BookMetadata, ...matches: BookMetadata[]) {
  const result: BookMetadata = {
    ...primary,
    authors: [...primary.authors], contributors: [...primary.contributors],
    genres: [...primary.genres], themes: [...primary.themes], coverUrls: [...primary.coverUrls],
  };
  for (const match of matches) {
    if (!sameAdaptation(primary, match)) continue;
    // ISBN providers sometimes put translation and production credits in the
    // author slot. A title-matched manga source can suggest the creator while
    // retaining those edition credits for librarian review.
    const editionCredits = result.authors.filter(name => /\b(translat(?:or|ed by)|editor|letterer|typesetter)\b/i.test(name));
    if ((!result.authors.length || editionCredits.length === result.authors.length || result.authors.every(hasJapaneseCharacters)) && match.authors.some(name => !hasJapaneseCharacters(name))) {
      const matchedCreators = match.authors.filter(name => !hasJapaneseCharacters(name));
      result.authors = cleanLabels(matchedCreators);
      result.contributors = cleanLabels([...result.contributors, ...editionCredits]);
    }
    result.originalTitle ||= match.originalTitle;
    result.romanizedTitle ||= match.romanizedTitle;
    if (match.alternativeTitles?.length) result.alternativeTitles = [...(result.alternativeTitles ?? []), ...match.alternativeTitles];
    result.series ||= match.series;

    result.demographic ||= match.demographic;
    result.bookType ||= match.bookType;
    result.description ||= professionalSynopsis(match.description);
    result.genres = normalizeGenreLabels([...result.genres, ...match.genres]);
    result.themes = cleanLabels([...result.themes, ...match.themes]);
    // Series databases include translators for many languages and assistants.
    // They cannot establish credits for this ISBN's English edition.
    const role=(credit:string)=>credit.match(/\(([^()]*)\)$/)?.[1]?.toLowerCase().replace(/illustration|artist|art/g,'illustrator');
    const existingRoles=new Set(result.contributors.map(role));
    const sharedCredits=match.contributors.filter(credit=>/\((?:story|art|illustration|original creator|story & art)\)$/i.test(credit) && !existingRoles.has(role(credit)) && !(role(credit)==='story'&&result.authors.some(author=>credit.startsWith(author+' ('))));
    if (!primary.officialEdition || !primary.contributors.length)
      result.contributors = cleanLabels([...result.contributors, ...sharedCredits]);
  }
  return result;
}

export function inferBookType(metadata: BookMetadata) {
  const evidence = `${metadata.title} ${metadata.publisher} ${metadata.genres.join(" ")}`;
  if (/light novel/i.test(evidence)) return "Light Novel";
  if (/manga|shonen|shojo|seinen|josei/i.test(evidence)) return "Manga";
  if (/comic|graphic novel/i.test(evidence)) return "Comic";
  return "";
}

export function likelyManga(metadata: BookMetadata) {
  return ["Manga", "Light Novel", "Adult Manga"].includes(metadata.bookType || inferBookType(metadata));
}

function comparableTitle(value: string) {
  return value.normalize("NFKC").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase()
    .replace(/\([^)]*vol(?:ume)?[^)]*\)/g, " ")
    .replace(/\bomnibus(?:\s+(?:vol(?:ume)?\.?\s*)?\d+)?\b/g, " ")
    .replace(/\b(?:vol(?:ume)?\.?|book)\s*\d+(?:\.\d+)?\b/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function titleMatches(query: string, candidates: string[]) {
  const expected = comparableTitle(query);
  return expected.length >= 2 && candidates.some(candidate => comparableTitle(candidate) === expected);
}

export function mangaSearchTitle(metadata: BookMetadata) {
  return (metadata.series || parseEditionTitle(metadata.title).series || metadata.title)
    .replace(/\s*\((?:light novel|manga)\)\s*$/i, "").trim();
}

export function normalizeContributorCredits(values: string[]) {
  const seen = new Set<string>();
  const roles: Record<string, string> = {
    art: "Illustrator", artist: "Illustrator", illustration: "Illustrator", illustrator: "Illustrator",
    translation: "Translator", translator: "Translator",
    editing: "Editor", editor: "Editor", lettering: "Letterer", letterer: "Letterer",
  };
  return values.map(raw => {
    const credit = raw.trim().replace(/\s+/g, " ");
    const parts = credit.match(/^(.+?)\s*\(([^()]*)\)$/);
    if (!parts) return credit;
    return parts[1] + " (" + (roles[parts[2].toLowerCase()] ?? parts[2]) + ")";
  }).filter(credit => {
    const key = credit.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}()]+/gu, "");
    if (!credit || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 24);
}

function uniqueCreatorNames(names: string[]) {
  const seen = new Set<string>();
  return names.map(name => name.trim()).filter(name => {
    const key = name.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function normalizeAlternativeTitles(values: string[], excluded: string[] = []) {
  const seen = new Set(excluded.map(value => value.normalize("NFKC").toLowerCase()));
  return values.map(value => cleanHtml(value).normalize("NFKC")).filter(value => {
    const key = value.toLowerCase();
    if (!value || value.length > 160 || /[;\r\n]|https?:/i.test(value) || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 24);
}

export function toFormMetadata(metadata: BookMetadata): FormMetadata {
  const stripMaterial = (value: string) => value.replace(/\s*\(\s*(?:light novel|manga)\s*\)/gi, "").trim();
  const title = /Manga|Light Novel/.test(metadata.bookType) ? stripMaterial(metadata.title) : metadata.title;
  const series = /Manga|Light Novel/.test(metadata.bookType) ? stripMaterial(metadata.series) : metadata.series;
  const [author = "", ...coAuthors] = uniqueCreatorNames(metadata.authors);
  const facets = catalogFacets(metadata.genres, metadata.themes);
  return {
    title: standardCatalogTitle(title, series, metadata.volume, metadata.bookType),
    binding: metadata.binding,
    original_title: metadata.originalTitle,
    romanized_title: metadata.romanizedTitle,
    alternative_titles: normalizeAlternativeTitles(metadata.alternativeTitles ?? [], [title, series, metadata.originalTitle, metadata.romanizedTitle]).join("; "),
    author,
    contributors: normalizeContributorCredits([...metadata.contributors, ...coAuthors]).join(", "),
    series_name: series,
    volume_number: metadata.volume,
    isbn: metadata.isbn13,
    publisher: metadata.publisher,
    publication_date: metadata.publicationDate,
    imprint: metadata.imprint,
    format: metadata.format || "Physical",
    book_type: metadata.bookType || "Other",
    demographic: metadata.demographic,
    age_rating: metadata.ageRating,
    themes: facets.themes.join(", "),
    description: metadata.description,
    cover_image_url: metadata.coverUrls[0] ?? "",
    genres: normalizeGenreLabels(facets.genres, 10, [metadata.title, metadata.series]).join(", "),
  };
}

export function fromFormMetadata(metadata: Partial<FormMetadata>): BookMetadata {
  const result = emptyBookMetadata(metadata.isbn ?? "");
  result.title = metadata.title ?? "";
  result.originalTitle = metadata.original_title ?? "";
  result.romanizedTitle = metadata.romanized_title ?? "";
  result.alternativeTitles = normalizeAlternativeTitles((metadata.alternative_titles ?? "").split(/[;\n]+/));
  result.authors = (metadata.author ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  result.contributors = (metadata.contributors ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  result.series = metadata.series_name ?? "";
  result.volume = metadata.volume_number ?? "";
  result.publisher = metadata.publisher ?? "";
  result.publicationDate = metadata.publication_date ?? "";
  result.imprint = metadata.imprint ?? "";
  result.format = isNonphysicalEditionFormat(metadata.format ?? "") ? "Digital" : metadata.format ?? "Physical";
  result.bookType = metadata.book_type ?? "";
  result.demographic = metadata.demographic ?? "";
  result.ageRating = metadata.age_rating ?? "";
  result.themes = (metadata.themes ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  result.genres = normalizeGenreLabels(metadata.genres ?? "");
  result.description = metadata.description ?? "";
  result.coverUrls = metadata.cover_image_url ? [metadata.cover_image_url] : [];
  return result;
}
