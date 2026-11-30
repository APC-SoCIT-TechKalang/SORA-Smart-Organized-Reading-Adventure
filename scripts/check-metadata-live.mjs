import {aniList} from '../apps/admin-dashboard/app/api/catalog/lookup/series-providers.ts';
import fs from 'node:fs';
import {recoverPublisherEdition} from '../apps/admin-dashboard/app/api/catalog/lookup/publisher-provider.ts';
import {buildEnrichmentPlan,applyEvidenceSuggestions} from '../apps/admin-dashboard/app/api/catalog/lookup/evidence-enrichment.ts';
import {enrichFromEvidence} from '../apps/admin-dashboard/app/api/catalog/lookup/evidence-provider.ts';
import {openLibraryAdapter,toFormMetadata,mergeMetadata,sameIsbn,emptyBookMetadata,jikanAdapter,titleMatches,sameAdaptation,mergeMangaEnrichment} from '../apps/admin-dashboard/app/api/catalog/lookup/metadata.ts';
import {catalogProviderFetch} from '../apps/admin-dashboard/lib/catalog-provider-fetch.ts';
for(const line of (fs.existsSync('apps/admin-dashboard/.env') ? fs.readFileSync('apps/admin-dashboard/.env','utf8') : '').split(/\r?\n/)){const m=line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);if(m&&['OPENROUTER_API_KEY','CATALOG_OPENROUTER_MODEL'].includes(m[1])&&!process.env[m[1]])process.env[m[1]]=m[2].replace(/^['"]|['"]$/g,'');}
const fields=['title','author','series_name','volume_number','book_type','description','genres','themes','original_title','romanized_title','contributors'];
const completeness=m=>Object.fromEntries(fields.map(k=>[k,Boolean(m[k]&&m[k]!=='Other')]));
const records=[];
const sourceOnly=process.argv.includes("--source-only");
for(const isbn of process.argv.slice(2).filter(v=>v!=="--source-only")){
 const start=Date.now();let baseline=emptyBookMetadata(isbn);
 try{const r=await catalogProviderFetch('https://openlibrary.org/isbn/'+isbn+'.json');if(r.ok){const data=await r.json();if([...(data.isbn_13||[]),...(data.isbn_10||[])].some(v=>sameIsbn(v,isbn)))baseline=openLibraryAdapter(data,isbn);}}catch{}
 const before=toFormMetadata(baseline); const published=await recoverPublisherEdition(isbn,baseline);let recovered=published?mergeMetadata(published,baseline):baseline;
 let seriesSource=false;
 const seriesResult=await aniList(recovered.series||recovered.title,recovered).catch(()=>null);if(seriesResult?.metadata){recovered=mergeMangaEnrichment(recovered,seriesResult.metadata);seriesSource=true;}
 const metadata=toFormMetadata(recovered);
 const evidence=[{ scope:'edition', source:'Open Library', metadata:baseline }];
 if(published)evidence.unshift({scope:'edition',source:published.publisher||'Publisher',metadata:published});
 if(seriesResult?.metadata)evidence.push({scope:'series',source:'AniList',metadata:seriesResult.metadata});
 const { tasks }=buildEnrichmentPlan(metadata,evidence,{ recheck:true });
 let ai=false,error='';
 if(!sourceOnly&&tasks.length){const result=await enrichFromEvidence(tasks,true);if(result){applyEvidenceSuggestions(metadata,result);ai=true;}else error='AI unavailable';}
 const result={isbn,publisher:!!published,seriesSource,ai,error,before:completeness(before),after:completeness(metadata),metadata,latencyMs:Date.now()-start};records.push(result);console.log(JSON.stringify(result));
}
fs.mkdirSync('work/metadata-verification',{recursive:true});fs.writeFileSync(sourceOnly?'work/metadata-verification/source-results.json':'work/metadata-verification/live-results.json',JSON.stringify(records,null,2));
