import { type FormMetadata, hasJapaneseCharacters, normalizeGenreLabels } from './metadata.ts';
import { cleanSeriesName } from '../../../../../../shared/catalog-identity.ts';
export const seriesKey = (s: string) => cleanSeriesName(s).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
const creatorKey = (s:string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
const creditOnly = (s:string) => /\b(translator|letterer|editor|illustrator|art)\b/i.test(s);
/** Recover only unanimous shared fields; never touch edition identity, cover or synopsis. */
export function recoverSeriesMetadata(target: FormMetadata, peers: Partial<FormMetadata>[]) {
 const matching=peers.filter(p=>["Manga","Light Novel","Adult Manga"].includes(target.book_type)).filter(p=>p.book_type===target.book_type && !!p.series_name && seriesKey(p.series_name)===seriesKey(target.series_name) && p.isbn!==target.isbn);
 const applied: (keyof FormMetadata)[]=[]; const conflicts:string[]=[];
 for(const key of ['author','original_title','romanized_title','themes','demographic'] as const){
  const values=matching.map(p=>p[key]?.trim()||'').filter(v=>v && (key!=='author'||!creditOnly(v)&&!hasJapaneseCharacters(v)));
  const byKey=new Map(values.map(v=>[key==='author'?creatorKey(v):v.normalize('NFKC').toLowerCase(),v]));
  if(byKey.size>1){conflicts.push(key);continue;}
  const value=values[0]; if(!value)continue;
  if(!target[key] || key==='author'&&(creditOnly(target.author)||creatorKey(target.author)===creatorKey(value))){if(target[key]!==value){target[key]=value;applied.push(key);}}
 }
 if(!target.genres){const labels=matching.map(p=>normalizeGenreLabels(p.genres||'').join(', ')).filter(Boolean);if(new Set(labels).size===1){target.genres=labels[0];applied.push('genres');}}
 return {applied, conflicts};
}
