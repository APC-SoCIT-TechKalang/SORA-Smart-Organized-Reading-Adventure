import { catalogProviderFetch } from '../../../../lib/catalog-provider-fetch.ts';
import { googleAdapter, cleanHtml, professionalSynopsis, normalizeGenreLabels, type BookMetadata } from './metadata.ts';
const text=(s:string)=>cleanHtml(s).replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/&#x([a-f0-9]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16))).replace(/&quot;/g,'"').replace(/&apos;|&#39;/g,"'").replace(/&amp;/g,'&').trim();
export function publisherAdapter(html:string,isbn:string):BookMetadata|null {
 // A generic landing page, another edition or a search result is not ISBN evidence.
 if(!html.includes('data-isbn="'+isbn+'"'))return null;
 const title=text(html.match(/<h1[^>]*data-component="book-detail-meta-title"[^>]*>([\s\S]*?)<\/h1>/i)?.[1]||'');
 if(!title)return null;
 const meta=(name:string)=>text(html.match(new RegExp('<meta[^>]*(?:name|property)="'+name+'"[^>]*content="([^"]*)"','i'))?.[1]||'');
 const authors:string[]=[]; const contributors:string[]=[];
 for(const m of html.matchAll(/<div[^>]*data-component="book-detail-meta-author"[^>]*>([\s\S]*?)<\/div>/gi)){
 const role=text(m[1].split('<a')[0]);const name=text(m[1].match(/<a[^>]*>([\s\S]*?)<\/a>/)?.[1]||'');
 if(!name)continue;if(/^author$|^written by$|^story by$/i.test(role))authors.push(name);else contributors.push(name+' ('+role.replace(/^illustrated by$/i,'Illustrator')+')');
 }
 const format=text(html.match(/data-component="book-detail-meta-format"[^>]*>([\s\S]*?)<\/div>/i)?.[1]||'');
 const rawType=/\blight novel\b/i.test(title)?'Light Novel':/\bmanga\b/i.test(title+' '+format)?'Manga':'';
 const record=googleAdapter({title:title.replace(/\s*\((?:light novel|manga)\)/gi,''),authors,description:meta('description')},isbn);
 record.bookType=rawType||record.bookType;
 const component=(key:string)=>text(html.match(new RegExp('data-component="book-detail-meta-'+key+'"[^>]*>([\\s\\S]*?)<\\/[^>]+>','i'))?.[1]||'');
 record.publisher=component('division');record.publicationDate=component('onsale').replace(/^On sale\s*/i,'');
 if(/ebook|e-book|digital|audio/i.test(format))record.format='Digital';record.contributors=contributors;record.description=professionalSynopsis(meta('description'));
 const cover=meta('og:image');if(/^https:\/\//.test(cover)&&cover.includes(isbn))record.coverUrls=[cover];
 return record;
}
export async function publisherEdition(isbn:string):Promise<BookMetadata|null>{
 try{const response=await catalogProviderFetch('https://www.penguinrandomhouseretail.com/book/?isbn='+encodeURIComponent(isbn));if(!response.ok)return null;const html=await response.text();return html.length<2000000?publisherAdapter(html,isbn):null;}catch{return null;}
}

export function yenPressAdapter(html:string,isbn:string):BookMetadata|null {
 if(!new RegExp('ISBN<\\/span>\\s*<p[^>]*>'+isbn+'<\\/p>','i').test(html))return null;
 const raw=text(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]||'');if(!raw)return null;
 const book=googleAdapter({title:raw.replace(/\s*\(light novel\)/gi,''),publisher:'Yen Press'},isbn);
 book.bookType=/light novel/i.test(raw)?'Light Novel':/\| Manga \|/i.test(text(html.match(/<title>([\s\S]*?)<\/title>/)?.[1]||''))?'Manga':book.bookType;
 for(const m of html.matchAll(/<p[^>]*>\s*(Author|Artist|Translated by):\s*<span>([^<]+)<\/span>/gi)){const name=text(m[2]);if(m[1].toLowerCase()==='author')book.authors.push(name);else book.contributors.push(name+' ('+(m[1].toLowerCase()==='artist'?'Illustrator':'Translator')+')');}
 book.authors=[...new Set(book.authors)];book.contributors=[...new Set(book.contributors)];
 book.description=professionalSynopsis(text(html.match(/class="content-heading-txt"[^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i)?.[1]||''));
 const details=html.match(/<section[^>]*class="book-details[^"]*"[^>]*>([\s\S]*?)<\/section>/i)?.[1]||'';
 book.genres=normalizeGenreLabels([...details.matchAll(/<a[^>]*href="\/genres\?[^"]*"[^>]*>([^<]+)<\/a>/gi)].map(m=>text(m[1])));
 book.coverUrls=[...html.matchAll(/data-src="(https:\/\/images\.yenpress\.com\/imgs\/[^"]+)"/g)].map(m=>text(m[1])).filter(u=>u.includes('/'+isbn+'.'));
 return book;
}
export async function recoverPublisherEdition(isbn:string,base:BookMetadata):Promise<BookMetadata|null>{
 const distributor=await publisherEdition(isbn);if(distributor)return distributor;
 if(!/yen|j-novel/i.test(base.publisher))return null;
 const slug=base.title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
 if(!slug)return null;
 const candidates=[slug,...(!slug.includes('light-novel')?[slug+'-light-novel']:[])];
 for(const candidate of candidates){try{const r=await catalogProviderFetch('https://yenpress.com/titles/'+isbn+'-'+candidate);if(r.ok){const value=yenPressAdapter(await r.text(),isbn);if(value)return value;}}catch{/* Try the next public publisher URL; failures are not absence. */}}
 return null;
}
