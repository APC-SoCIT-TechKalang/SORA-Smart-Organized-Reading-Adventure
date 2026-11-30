import { type FormMetadata, hasJapaneseCharacters, normalizeAlternativeTitles, normalizeGenreLabels } from './metadata.ts';
import { cleanSeriesName } from '../../../../../../shared/catalog-identity.ts';
export const seriesKey = (s: string) => cleanSeriesName(s.replace(/\s*\((?:manga|light novel)\)\s*$/i, "")).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
export const sharedSeriesFields = ["author", "original_title", "romanized_title", "alternative_titles", "genres", "themes", "demographic"] as const;
export type SeriesEvidence = Partial<Pick<FormMetadata, typeof sharedSeriesFields[number] | "series_name" | "isbn" | "book_type">>;
const creatorKey = (s:string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
const creditOnly = (s:string) => /\b(translator|letterer|editor|illustrator|art)\b/i.test(s);
/** Recover only unanimous shared fields; never touch edition identity, cover or synopsis. */
export function recoverSeriesMetadata(target: FormMetadata, peers: Partial<FormMetadata>[]) {
 const key = seriesKey(target.series_name);
 const candidates = key && ["Manga","Light Novel","Adult Manga"].includes(target.book_type)
   ? peers.filter(p=>p.book_type===target.book_type && !!p.series_name && seriesKey(p.series_name)===key && p.isbn!==target.isbn)
   : [];
 const targetCreator = target.author && !creditOnly(target.author) ? creatorKey(target.author) : "";
 const peerCreators = new Set(candidates.map(peer => peer.author && !creditOnly(peer.author) ? creatorKey(peer.author) : "").filter(Boolean));
 const matching = targetCreator
   ? candidates.filter(peer => !peer.author || creditOnly(peer.author) || creatorKey(peer.author) === targetCreator)
   : peerCreators.size > 1 ? [] : candidates;
 const applied: (keyof FormMetadata)[]=[]; const conflicts:string[]=[];
 if (!targetCreator && peerCreators.size > 1) conflicts.push("author");
 for(const key of ['author','original_title','romanized_title','themes','demographic'] as const){
  const values=matching.map(p=>p[key]?.trim()||'').filter(v=>v && (key!=='author'||!creditOnly(v)&&!hasJapaneseCharacters(v)));
  const byKey=new Map(values.map(v=>[key==='author'?creatorKey(v):v.normalize('NFKC').toLowerCase(),v]));
  if(byKey.size>1){conflicts.push(key);continue;}
  const value=values[0]; if(!value)continue;
  if(!target[key] || key==='author'&&creditOnly(target.author)){if(target[key]!==value){target[key]=value;applied.push(key);}}
 }
 if(!target.genres){const labels=matching.map(p=>normalizeGenreLabels(p.genres||'').sort().join(', ')).filter(Boolean);if(new Set(labels).size===1){target.genres=labels[0];applied.push('genres');}}
 const aliases = normalizeAlternativeTitles(
   [target.alternative_titles, ...matching.map(peer => peer.alternative_titles)].flatMap(value => value?.split(";") ?? []),
   [target.title, target.series_name, target.original_title, target.romanized_title],
 ).join("; ");
 if (matching.some(peer => peer.alternative_titles) && aliases && aliases !== target.alternative_titles) {
   target.alternative_titles = aliases;
   applied.push("alternative_titles");
 }
 return {applied, conflicts};
}
