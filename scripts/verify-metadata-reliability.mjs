import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
const directory=resolve(process.argv[2]||'outputs/metadata-reliability');
const base=resolve(process.argv[3]||join(directory,'baseline'));
const current=await import(pathToFileURL(resolve('apps/admin-dashboard/app/api/catalog/lookup/publisher-provider.ts')));
const baseline=await import(pathToFileURL(join(base,'apps/admin-dashboard/app/api/catalog/lookup/publisher-provider.ts')));
const metadata=await import(pathToFileURL(resolve('apps/admin-dashboard/app/api/catalog/lookup/metadata.ts')));
const beforeMetadata=await import(pathToFileURL(join(base,'apps/admin-dashboard/app/api/catalog/lookup/metadata.ts')));
const isbns=JSON.parse((await readFile(join(directory,'isbns.json'),'utf8')).replace(/^\uFEFF/,''));
await mkdir(join(directory,'responses'),{recursive:true});
const originalFetch=globalThis.fetch;const pending=new Map();const calls={};let requests=0,hits=0;
globalThis.fetch=async (url,options={})=>{
 const address=String(url);if(!/^https:\/\/(?:www\.penguinrandomhouseretail\.com|www\.simonandschuster\.net|www\.viz\.com|yenpress\.com|sevenseasentertainment\.com)\//.test(address))throw Error('Unexpected benchmark host');
 const key=createHash('sha256').update(address).digest('hex');
 try {
  const captured=JSON.parse(await readFile(join(directory,'responses',key+'.json'),'utf8'));
  const bytes=await readFile(join(directory,'responses',key+'.body'));hits++;
  return new Response(captured.status===204?null:bytes,{status:captured.status,headers:captured.headers});
 } catch { /* Capture a previously unseen public source. */ }
 if(pending.has(key)){hits++;return (await pending.get(key)).clone();}
 const promise=(async()=>{requests++;const host=new URL(address).hostname;calls[host]=(calls[host]||0)+1;const response=await originalFetch(address,{...options,signal:AbortSignal.timeout(15000)});const bytes=new Uint8Array(await response.arrayBuffer());await writeFile(join(directory,'responses',key+'.body'),bytes);await writeFile(join(directory,'responses',key+'.json'),JSON.stringify({url:address,status:response.status,headers:Object.fromEntries(response.headers)}));return new Response(response.status===204?null:bytes,{status:response.status,headers:response.headers});})();
 pending.set(key,promise);try{return(await promise).clone();}catch(e){pending.delete(key);throw e;}
};
const fields=['title','author','contributors','original_title','romanized_title','alternative_titles','series_name','volume_number','publisher','imprint','publication_date','book_type','format','binding','age_rating','genres','themes','demographic','description','cover_image_url'];
const results=[];
for(const isbn of isbns){
 if(!metadata.validIsbn(isbn)){results.push({isbn,invalid:true});continue;}
 const row={isbn};for(const [label,provider] of [['before',baseline],['after',current]]){
   const start=performance.now(), prior=requests, priorHits=hits;const book=await provider.recoverPublisherEdition(isbn,metadata.emptyBookMetadata(isbn));
   row[label]={found:!!book,metadata:book?(label==='before'?beforeMetadata:metadata).toFormMetadata(book):null,source:book?.sourceUrl,latencyMs:Math.round(performance.now()-start),networkRequests:requests-prior,responseReplays:hits-priorHits};
 }
 results.push(row);await writeFile(join(directory,'publisher-results.json'),JSON.stringify(results,null,2));console.log(JSON.stringify({isbn,before:row.before.found,after:row.after.found,author:row.after.metadata?.author,rating:row.after.metadata?.age_rating}));
}
const summary={cases:results.length,valid:results.filter(r=>!r.invalid).length,invalid:results.filter(r=>r.invalid).map(r=>r.isbn),requests,calls,transportCacheHits:hits};
for(const label of ['before','after']){const records=results.filter(r=>!r.invalid);summary[label]={found:records.filter(r=>r[label].found).length,fields:Object.fromEntries(fields.map(field=>[field,records.filter(r=>r[label].metadata?.[field]&&r[label].metadata[field]!=='Other').length])),missingRequired:Object.fromEntries(['title','author','genres','age_rating','book_type'].map(field=>[field,records.filter(r=>!r[label].metadata?.[field]||r[label].metadata[field]==='Other').length]))};}
await writeFile(join(directory,'publisher-summary.json'),JSON.stringify(summary,null,2));console.log(JSON.stringify(summary,null,2));
