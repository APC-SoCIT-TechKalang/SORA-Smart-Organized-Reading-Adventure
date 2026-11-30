import { catalogProviderFetch } from '../../../../lib/catalog-provider-fetch.ts';
import { retryAfterMs } from '../../../../lib/catalog-retry.ts';
import { cleanHtml, googleAdapter, hasJapaneseCharacters, sameIsbn, type BookMetadata } from './metadata.ts';

const shogakukan = 'https://shogakukan-comic.jp';
const ndl = 'https://ndlsearch.ndl.go.jp';
export const japaneseIsbn = (isbn: string) => /^9784\d{9}$/.test(isbn);
const text = (value: string | undefined) => cleanHtml((value ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'));
const element = (body: string, name: string) =>
  text(body.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'i'))?.[1]);

export function shogakukanEdition(html: string, isbn: string): BookMetadata | null {
  const print = html.match(/<div[^>]*class="[^"]*\bdetail_paper\b[^"]*"[^>]*>([\s\S]*?<\/table>)/i)?.[1] ?? '';
  const field = (label: string) => text(print.match(new RegExp(`<th[^>]*>\\s*${label}\\s*<\\/th>\\s*<td[^>]*>([\\s\\S]*?)<\\/td>`, 'i'))?.[1]);
  if (!sameIsbn(field('ISBN'), isbn)) return null;
  const [, headline, credits] = html.match(/<h1[^>]*>([^<]+)<\/h1>\s*<div[^>]*class="author_list"[^>]*>([\s\S]*?)<\/div>/i) ?? [];
  const title = text(headline);
  if (!title) return null;
  const links = [...(credits ?? '').matchAll(/<a[^>]+href="\/author\?cd=\d+"[^>]*>([^<]+)<\/a>/g)].map(match => text(match[1]));
  // A joint credit without roles is kept as printed, without assigning invented roles.
  const synopsis = text(html.match(/<dt>\s*内容紹介\s*<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/)?.[1]);
  const book = googleAdapter({ title, authors: links, publisher: 'Shogakukan', publishedDate: field('発売日').replace(/\//g, '-'), description: synopsis }, isbn);
  book.originalTitle = title;
  book.bookType = 'Manga';
  book.officialEdition = true;
  book.sourceUrl = `${shogakukan}/book?isbn=${isbn}`;
  const cover = html.match(/property="og:image"\s+content="([^"]+)"/)?.[1];
  if (cover === `${shogakukan}/book-images/ogp/books/${isbn}.jpg`) book.coverUrls = [cover];
  return book;
}

/** Parse the NDL OpenSearch RSS fields without resolving XML entities or external resources. */
export function ndlEdition(xml: string, isbn: string): BookMetadata | null {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) return null;
  const items = [...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].map(match => match[1]).filter(item =>
    [...item.matchAll(/<dc:identifier\b[^>]*\bxsi:type=["']dcndl:ISBN["'][^>]*>([^<]+)<\/dc:identifier>/gi)]
      .some(match => sameIsbn(text(match[1]), isbn)));
  if (items.length !== 1) return null;
  const item = items[0];
  const title = element(item, 'dc:title');
  if (!hasJapaneseCharacters(title)) return null;
  const authors = [...item.matchAll(/<dc:creator(?:\s[^>]*)?>([^<]+)<\/dc:creator>/g)]
    .map(match => text(match[1]).replace(/,\s*\d{4}-\d*$/, '').replace(/,\s*/g, ' ').trim()).filter(Boolean);
  const book = googleAdapter({ title, authors, publisher: element(item, 'dc:publisher'), publishedDate: element(item, 'dcterms:issued').replace(/\./g, '-'), volume: element(item, 'dcndl:volume') }, isbn);
  book.originalTitle = title;
  book.officialEdition = true;
  book.titleReading = element(item, 'dcndl:titleTranscription');
  if (authors.length === 1) {
    book.authorReading = element(item, 'dcndl:creatorTranscription').replace(/,\s*\d{4}-\d*$/, '').replace(/,\s*/g, ' ');
  }
  const volume = element(item, 'dcndl:volume');
  if (/^\d+$/.test(volume)) book.series ||= title;
  // NDL seriesTitle is often the imprint/line rather than the work title.
  book.imprint = element(item, 'dcndl:seriesTitle');
  const category = element(item, 'dcndl:genre');
  if (/^(?:漫画|マンガ|コミック)$/.test(category)) book.bookType = 'Manga';
  if (/^(?:ライトノベル|Light Novel)$/i.test(category)) book.bookType = 'Light Novel';
  if (/electronic|digital|電子/u.test(element(item, 'dc:type') + ' ' + element(item, 'dc:format'))) book.format = 'Digital';
  const link = element(item, 'link');
  book.sourceUrl = /^https:\/\/ndlsearch\.ndl\.go\.jp\/books\/[\w-]+$/.test(link) ? link : `${ndl}/search?keyword=${isbn}`;
  return book;
}

export async function japaneseEdition(isbn: string, source: 'Shogakukan' | 'National Diet Library'): Promise<{
  source: string; status: number; metadata: BookMetadata | null; retrySeconds?: number; rejectedReason?: string;
}> {
  const publisher = source === 'Shogakukan';
  const url = publisher ? `${shogakukan}/book?isbn=${isbn}` : `${ndl}/api/opensearch?dpid=iss-ndl-opac&isbn=${isbn}`;
  const response = await catalogProviderFetch(url, { redirect: 'error', timeoutMs: 6500 });
  if (!response.ok) return { source, status: response.status, metadata: null, retrySeconds: Math.ceil((retryAfterMs(response.headers.get('Retry-After')) ?? 30_000) / 1000) };
  const body = await response.text();
  return { source, status: response.status, metadata: body.length > 1_500_000 ? null : publisher ? shogakukanEdition(body, isbn) : ndlEdition(body, isbn) };
}
