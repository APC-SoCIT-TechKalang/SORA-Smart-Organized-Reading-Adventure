import { catalogProviderFetch } from '../../../../lib/catalog-provider-fetch.ts';
import { normalizeAgeRating } from '../../../../lib/age-rating.ts';
import { distributorEdition, sevenSeasEdition, vizEdition } from './additional-editions.ts';
import { isNonphysicalEditionFormat } from '../../../../../../shared/catalog-format.ts';
import { googleAdapter, cleanHtml, professionalSynopsis, normalizeGenreLabels, normalizeContributorCredits, normalizeIsbn, mergeMetadata, type BookMetadata } from './metadata.ts';
const text=(s:string)=>cleanHtml(s).replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/&#x([a-f0-9]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16))).replace(/&quot;/g,'"').replace(/&apos;|&#39;/g,"'").replace(/&amp;/g,'&').trim();

function combineEditions(primary: BookMetadata, secondary: BookMetadata) {
  const record = mergeMetadata(primary, secondary);
  record.editionSources = [...(primary.editionSources ?? [primary]), ...(secondary.editionSources ?? [secondary])];
  return record;
}

const distributorGenres: Record<string, string[]> = {
  'fantasy, sci-fi, & dystopian': ['Fantasy', 'Science Fiction', 'Dystopian'],
  'crime & mystery': ['Crime', 'Mystery'],
  'mystery & thriller': ['Mystery', 'Thriller'],
  'humorous': ['Comedy'],
  'superheroes & supervillains': ['Superhero'],
};
const storyGenres = /^(?:action|adventure|comedy|crime|drama|dystopian|fantasy|historical fiction|horror|mystery|romance|science fiction|slice[- ]of[- ]life|sports|supernatural|thriller|western)$/i;
const ancillaryProduct = /\b(?:activity book|coloring book|card game|role.playing game|rulebook|character encyclopedia|art book)\b/i;

export function editionAgeRating(label: string): string {
  return normalizeAgeRating(label.replace(/\s+/g, ' ').trim());
}
export function publisherAdapter(html:string,isbn:string):BookMetadata|null {
 // Related results also have data-isbn. Only accept the main book detail.
 const detailIsbn = html.match(/data-component="book-detail-meta-isbn"[^>]*>([^<]+)</i)?.[1];
 if (!detailIsbn || normalizeIsbn(detailIsbn) !== isbn) return null;
 const title=text(html.match(/<h1[^>]*data-component="book-detail-meta-title"[^>]*>([\s\S]*?)<\/h1>/i)?.[1]||'');
 if(!title)return null;
 const meta=(name:string)=>text(html.match(new RegExp('<meta[^>]*(?:name|property)="'+name+'"[^>]*content="([^"]*)"','i'))?.[1]||'');
 const authors:string[]=[]; const contributors:string[]=[];
 for(const m of html.matchAll(/<div[^>]*data-component="book-detail-meta-author"[^>]*>([\s\S]*?)<\/div>/gi)){
 const role=text(m[1].split('<a')[0]);const name=text(m[1].match(/<a[^>]*>([\s\S]*?)<\/a>/)?.[1]||'');
 if (!name) continue;
 if (!role || /^(?:author|written by|story by|story and art by|text by)$/i.test(role)) authors.push(name);
 else contributors.push(name+' ('+role.replace(/^illustrated by$/i,'Illustrator')+')');
 }
 const format=text(html.match(/data-component="book-detail-meta-format"[^>]*>([\s\S]*?)<\/div>/i)?.[1]||'');
 const categories = [...html.matchAll(/data-component="book-detail-meta-category-link"[^>]*>([^<]+)<\/a>/gi)].map(match => text(match[1]));
 const rawType = ancillaryProduct.test(title) ? 'Other'
   : /\blight novels?\b/i.test([title, ...categories].join(' ')) ? 'Light Novel'
   : /\bManga RTL\b|\(Manga\)/i.test(title + ' ' + format) || categories.includes('Manga') ? 'Manga' : '';
 const series = text(html.match(/data-component="book-detail-meta-series"[^>]*>[\s\S]*?<a\b[^>]*>([\s\S]*?)<\/a>/i)?.[1] ?? '');
 const genres = categories.flatMap(label => distributorGenres[label.toLowerCase()] ?? (storyGenres.test(label) ? [label] : []));
 const record=googleAdapter({title:title.replace(/\s*\((?:light novel|manga)\)/gi,''),authors,series,description:meta('description'),categories: genres},isbn);
 record.title=title; record.officialEdition=true;
 record.ancillaryProduct = ancillaryProduct.test(title);
 record.bookType=rawType||record.bookType;
 const component=(key:string)=>text(html.match(new RegExp('data-component="book-detail-meta-'+key+'"[^>]*>([\\s\\S]*?)<\\/[^>]+>','i'))?.[1]||'');
 record.publisher=component('division');record.publicationDate=component('onsale').replace(/^On sale\s*/i,'');
 record.imprint=component('imprint') || record.publisher;
 const explicitMinimum = meta('description').match(/(?:^|[.!?]\s*)(?:Recommended for |For )?((?:Ages? )?\d{1,2} (?:and|&) up)\.?\s*$/i)?.[1]?.replace('&', 'and');
 const ratingLabels = [component('age-rating'), component('content-rating'), meta('contentRating'), explicitMinimum].filter((value): value is string => Boolean(value));
 const ratings = new Set(ratingLabels.map(editionAgeRating));
 record.ageRating = ratings.size === 1 ? [...ratings][0] : '';
 record.editionLabels = { age_rating: ratingLabels };
 record.originalTitle = component('original-title');
 record.romanizedTitle = component('romanized-title');
 record.alternativeTitles = [component('alternate-title'), component('alternative-title')].filter(Boolean);
 if(isNonphysicalEditionFormat(format))record.format='Digital';
 record.binding = /paperback/i.test(format) ? 'Paperback' : /hardcover|hardback/i.test(format) ? 'Hardcover' : undefined;
 record.contributors=normalizeContributorCredits(contributors);record.description=professionalSynopsis(meta('description'));
 const cover=meta('og:image');if(/^https:\/\//.test(cover)&&cover.includes(isbn))record.coverUrls=[cover];
 return record;
}
export async function publisherEdition(isbn:string):Promise<BookMetadata|null>{
 const url = 'https://www.penguinrandomhouseretail.com/book/?isbn=' + encodeURIComponent(isbn);
 try {
   const response = await catalogProviderFetch(url);
   if (!response.ok) return distributorEdition(isbn);
   const html = await response.text();
   const record = html.length < 2000000 ? publisherAdapter(html, isbn) : null;
   if (record) record.sourceUrl = url;
   if (record && !record.authors.length) {
     const fallback = await distributorEdition(isbn);
     if (fallback) return combineEditions(record, fallback);
   }
   return record ?? distributorEdition(isbn);
 } catch { return distributorEdition(isbn); }
}

export function yenPressAdapter(html:string,isbn:string):BookMetadata|null {
 if(!new RegExp('ISBN<\\/span>\\s*<p[^>]*>'+isbn+'<\\/p>','i').test(html))return null;
 const raw=text(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]||'');if(!raw)return null;
 const book=googleAdapter({title:raw.replace(/\s*\(light novel\)/gi,''),publisher:'Yen Press'},isbn);
 book.title=raw; book.officialEdition=true;
 book.bookType=/light novel/i.test(raw)?'Light Novel':/\| Manga \|/i.test(text(html.match(/<title>([\s\S]*?)<\/title>/)?.[1]||''))?'Manga':book.bookType;
 const roles: Record<string,string> = { artist: 'Illustrator', 'translated by': 'Translator', letterer: 'Letterer', editor: 'Editor' };
 for(const m of html.matchAll(/<p[^>]*>\s*(Author|Artist|Translated by|Letterer|Editor):\s*<span>([^<]+)<\/span>/gi)){
   const name=text(m[2]), role=m[1].toLowerCase();
   if(role==='author')book.authors.push(name);else book.contributors.push(name+' ('+roles[role]+')');
 }
 book.authors=[...new Set(book.authors)];book.contributors=normalizeContributorCredits(book.contributors);
 book.description=professionalSynopsis(text(html.match(/class="content-heading-txt"[^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i)?.[1]||''));
 const details=html.match(/<section[^>]*class="book-details[^"]*"[^>]*>([\s\S]*?)<\/section>/i)?.[1]||'';
 // Yen publishes both ISBNs on one page. Use the panel that names this ISBN.
 const isbnPattern = new RegExp('ISBN<\\/span>\\s*<p[^>]*>' + isbn + '<\\/p>', 'i');
 const panels = [...details.matchAll(/<!--\s*(Digital|Main)\s*-->([\s\S]*?)(?=<!--\s*(?:Digital|Main)\s*-->|$)/gi)];
 const panel = panels.find(match => isbnPattern.test(match[2]));
 if (panel?.[1].toLowerCase() === 'digital') book.format = 'Digital';
 const editionDetails = panel?.[2] ?? (panels.length ? '' : details);
 const bindings = [...new Set([...html.matchAll(/<span[^>]*class="deliver\b[^"\n]*"[^>]*>\s*(Paperback|Hardcover)\s*<\/span>/gi)].map(match => match[1].toLowerCase()))];
 if (panel?.[1].toLowerCase() === 'main' && bindings.length === 1) book.binding = bindings[0] === 'paperback' ? 'Paperback' : 'Hardcover';
 const detail = (label: string) => text(editionDetails.match(new RegExp(label + '<\\/span>\\s*<p[^>]*>([\\s\\S]*?)<\\/p>', 'i'))?.[1] ?? '');
 const rating = detail('Age Rating');
 book.ageRating = editionAgeRating(rating);
 book.editionLabels = { age_rating: rating ? [rating] : [] };
 book.originalTitle = detail('Original Title') || detail('Japanese Title');
 book.romanizedTitle = detail('Romanized Title');
 book.alternativeTitles = [detail('Alternative Title'), detail('Alternate Title')].filter(Boolean);
 book.publicationDate = detail('Release Date');
 book.imprint = detail('Imprint');
 const series = detail('Series');
 if (series && !/^standalone$/i.test(series)) book.series = series.replace(/\s*\((?:light novel|manga)\)\s*$/i, '');
 // Genre tags precede the format panels. They describe the work, not ISBN binding.
 const labels = panels.length ? details : editionDetails;
 book.genres=normalizeGenreLabels([...labels.matchAll(/<a[^>]*href="\/genres\?[^"]*"[^>]*>([^<]+)<\/a>/gi)].map(m=>text(m[1])));
 book.coverUrls=[...html.matchAll(/data-src="(https:\/\/images\.yenpress\.com\/imgs\/[^"]+)"/g)].map(m=>text(m[1])).filter(u=>u.includes('/'+isbn+'.'));
 return book;
}
const yenOrigin = 'https://yenpress.com';
const indexTtl = 24 * 60 * 60 * 1000;
let yenIndex: { expires: number; editions: Map<string, string> } | undefined;
let yenIndexRequest: Promise<Map<string, string>> | undefined;
let yenRetryAt = 0;

export function parseYenEditionIndex(xml: string): Map<string, string> {
  const editions = new Map<string, string>();
  for (const match of xml.matchAll(/<loc>\s*(https:\/\/yenpress\.com\/titles\/(\d{13})-[a-z0-9-]+)\s*<\/loc>/gi)) {
    if (!editions.has(match[2])) editions.set(match[2], match[1]);
  }
  return editions;
}

export async function fetchYenEditionPaths(): Promise<[string, string][]> {
      const response = await catalogProviderFetch(yenOrigin + '/sitemap.xml', { redirect: 'error', timeoutMs: 9_000, cacheResponse: false });
      if (!response.ok || !response.body) throw new Error('Publisher index unavailable');
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let xml = '';
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 8_000_000) {
          await reader.cancel();
          throw new Error('Publisher index exceeded size limit');
        }
        xml += decoder.decode(value, { stream: true });
      }
      const editions = parseYenEditionIndex(xml + decoder.decode());
      if (!editions.size) throw new Error('Publisher index schema changed');
      return [...editions].map(([isbn, url]) => [isbn, new URL(url).pathname]);
}

async function yenEditionIndex(load = fetchYenEditionPaths): Promise<Map<string, string>> {
  if (yenIndex && yenIndex.expires > Date.now()) return yenIndex.editions;
  if (yenIndexRequest) return yenIndexRequest;
  if (Date.now() < yenRetryAt) return yenIndex?.editions ?? new Map<string, string>();
  yenIndexRequest = load().then(paths => {
    const editions = new Map(paths.map(([isbn, path]) => [isbn, yenOrigin + path]));
    yenIndex = { editions, expires: Date.now() + indexTtl };
    return editions;
  }).catch(() => { yenRetryAt = Date.now() + 60_000; return yenIndex?.editions ?? new Map<string, string>(); });
  try { return await yenIndexRequest; }
  finally { yenIndexRequest = undefined; }
}

export async function recoverPublisherEdition(isbn: string, base: BookMetadata, loadIndex = fetchYenEditionPaths, useDistributor = true): Promise<BookMetadata | null> {
  const distributor = useDistributor ? publisherEdition(isbn) : Promise.resolve(null);
  const knownYen = /yen|j-novel/i.test(base.publisher);
  if (base.publisher && base.title && !knownYen) {
    const record = await distributor;
    const seven = await sevenSeasEdition(isbn, record ?? base);
    return record && seven ? combineEditions(record, seven) : record ?? seven;
  }

  const distributed = await distributor;
  if (distributed && !/yen|j-novel/i.test(distributed.publisher)) {
    const viz = await vizEdition(isbn, distributed);
    if (viz) return combineEditions(viz, distributed);
    const seven = await sevenSeasEdition(isbn, distributed);
    return seven ? combineEditions(distributed, seven) : distributed;
  }
  const yen = (async () => {
  const indexed = (await yenEditionIndex(loadIndex)).get(isbn);
  const candidates = indexed ? [indexed] : [];
  // Some alternate binding ISBNs appear only on the edition page.
  if (knownYen && base.title) {
    const slug = base.title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
    const editionSlug = slug.replace(/(-vol(?:ume)?-?\d+)(?:-.*)?$/, '$1');
    const withArticle = editionSlug.startsWith('the-') ? editionSlug : 'the-' + editionSlug;
    const suffix = base.bookType === 'Light Novel' ? 'light-novel' : 'manga';
    if (slug && !indexed) candidates.push(...[withArticle + '-' + suffix, slug].map(part => yenOrigin + '/titles/' + isbn + '-' + part));
  }
  for (const url of new Set(candidates)) {
    try {
      const response = await catalogProviderFetch(url, { redirect: 'error' });
      if (!response.ok) continue;
      const record = yenPressAdapter(await response.text(), isbn);
      if (record) { record.sourceUrl = url; return record; }
    } catch { /* Continue with the remaining publisher candidates. */ }
  }
  return null;
  })();
  const yenBook = await yen;
  const primary = distributed ?? yenBook;
  const hint = primary ?? base;
  const seven = await sevenSeasEdition(isbn, hint);
  if (seven) return primary ? combineEditions(primary, seven) : seven;
  return primary;
}
