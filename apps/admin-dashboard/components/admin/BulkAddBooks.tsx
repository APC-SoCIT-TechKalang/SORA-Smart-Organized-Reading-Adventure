"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BookOpen, Download, LoaderCircle, Pencil, Plus, Printer, ScanLine, Trash2, Upload, X } from "lucide-react";
import { database, staffLookup } from "../../lib/supabase";
import { StaffSignInRequiredError } from "../../lib/authenticated-request";
import { decodeRegistrationDraft, encodeRegistrationDraft } from "../../lib/registration-draft";
import { updateCatalogIdentity } from "../../lib/catalog-title";
import { normalizeAgeRating } from "../../lib/age-rating";
import type { Shelf } from "./dashboard-data";
import { EnrichmentDiagnostics } from "./EnrichmentDiagnostics";
import type { EnrichmentReport } from "../../lib/enrichment-diagnostic-report";
import { AgeRatingSelect } from "./AgeRatingSelect";
import { ArchivedEditionNotice } from "./ArchivedEditionNotice";
import { CoverFinder, findEditionCovers } from "./CoverFinder";
import { BookConditionSelect } from "./BookConditionSelect";
import { registrationDate } from "../../lib/book-registration-defaults";
import { ExistingEditionEditor } from "./ExistingEditionEditor";
import { SeriesSelector } from "./SeriesSelector";
import { printBookLabels, type BookLabel } from "./BookBarcodeLabels";
import { retryCatalogLookup, CatalogCooldownError, DeferredCatalogLookup } from "../../lib/catalog-retry";
import { LookupActivity } from "./LookupActivity";
import { ConfirmRemoval } from "./ConfirmRemoval";
import { assignMissingQueueRatings, mergeLookupIntoQueue, markAllBooksReviewed, recoverBatchSeries, bookImportTemplate, bulkRowError, catalogGenreSummary, cleanBookGenres, emptyBulkRow, expandBookQuantities, fillRepeatedBooks, normalizeBookIsbn, parseBookBatch, removeQueuedRows, validBookIsbn, type BulkBookRow } from "./book-batch";

type Mode = "collection" | "new";
type ExistingBook = { series_name?:string|null; volume_number?:number|null; book_id:number; isbn:string; title:string; book_genre:string|null; book_type:string; age_rating:number; coverimage_url:string|null; archived_at:string|null; authors:{author_firstname:string;author_lastname:string}|null };
type LookupResponse = { diagnosticReport?: EnrichmentReport; seriesEvidence?: BulkBookRow["seriesEvidence"]; existingBookId?:number|null; error?:string; metadata?:Record<string,string>; coverCandidates?:string[]; reviewFields?:string[]; archived?:boolean; unsupportedAgeRating?:boolean };
type Props = { data:{shelves:Shelf[]}; close:()=>void; run:(action:()=>PromiseLike<{error:unknown}>,success:string)=>Promise<boolean> };
const field = "w-full rounded-xl border border-[#e5cda9] bg-[#fffdfa] px-3 py-2.5 text-sm text-[#54341f] outline-none placeholder:text-[#b39a86] focus:border-[#d28a2e] focus:ring-2 focus:ring-[#f4d58b]/50";
const shelfName = (name:string) => name.match(/Shelf A\d+/i)?.[0] || name;

const mergeImportedMetadata = mergeLookupIntoQueue;

export function BulkAddBooks({ data, close, run }:Props) {
  const [mode,setMode] = useState<Mode>("new");
  const [rows,setRows] = useState<BulkBookRow[]>([]);
  const [paste,setPaste] = useState("");
  const [scan,setScan] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [showErrors,setShowErrors] = useState(false);
  const [labels,setLabels] = useState<BookLabel[]>([]);
  const [progress,setProgress] = useState("");
  const [cooldownSeconds,setCooldownSeconds] = useState(0);
  const [editingIndex,setEditingIndex] = useState<number|null>(null);
  const [visibleCount,setVisibleCount] = useState(100);
  const [pendingIsbns,setPendingIsbns] = useState<string[]>([]);
  const [completedLookups,setCompletedLookups] = useState(0);
  const [lookupFailures,setLookupFailures] = useState<Record<string,string>>({});
  const [selectedIds,setSelectedIds] = useState<string[]>([]);
  const [removing,setRemoving] = useState<{ids:string[];pending:string[]} | null>(null);
  const [reviewAllOpen,setReviewAllOpen] = useState(false);
  const [notice,setNotice] = useState("");
  const [authRequired,setAuthRequired] = useState(false);
  const [draftKey,setDraftKey] = useState("");
  const [draftSaved,setDraftSaved] = useState(false);
  const [draftReady,setDraftReady] = useState(false);
  const [bulkRating,setBulkRating] = useState("");
  const [bulkShelf,setBulkShelf] = useState(data.shelves[0] ? shelfName(data.shelves[0].name) : "");
  const requestIds = useRef<string[]>([]);
  const importedLookups = useRef(new Set<string>());
  const autoImportPaused = useRef(false);
  const lookupIds = useRef(new Map<string,string>());
  const queueVersion = useRef(0);
  const lookupMounted = useRef(true);
  const cancelledLookups = useRef(new Set<string>());
  const shelves = data.shelves.map(item=>shelfName(item.name));
  const copies = rows.reduce((sum,row)=>sum+row.quantity,0);
  const invalidCount = rows.filter(row=>!pendingIsbns.includes(normalizeBookIsbn(row.isbn))&&bulkRowError(row)).length;
  const readyCount = rows.filter(row=>!pendingIsbns.includes(normalizeBookIsbn(row.isbn))&&!bulkRowError(row)).length;
  const importRemaining = new Set(rows.filter(row=>!row.existingBookId&&validBookIsbn(row.isbn)&&!importedLookups.current.has(normalizeBookIsbn(row.isbn))).map(row=>normalizeBookIsbn(row.isbn))).size;

  useEffect(()=>{
    let cancelled=false;
    lookupMounted.current=true;
    void database().auth.getSession().then(({data:{session}})=>{
      if(cancelled)return;
      if(!session){setAuthRequired(true);setDraftReady(true);return;}
      const key=`sora-registration-draft:${session.user.id}`;
      try{
        const draft=decodeRegistrationDraft(sessionStorage.getItem(key));
        if(draft?.rows.length){setRows(draft.rows);requestIds.current=draft.requestIds;autoImportPaused.current=true;setNotice('Your unsaved registration queue was restored. Recheck incomplete books before registering.');}
      }catch{setNotice('Browser storage is unavailable. Keep a copy of your queued ISBNs before leaving.');}
      setDraftKey(key);
      setDraftReady(true);
    }).catch(()=>{if(!cancelled){setNotice('Could not load the saved queue. Retry after checking your connection.');setDraftReady(true);}});
    return ()=>{cancelled=true;lookupMounted.current=false;};
  },[]);

  useEffect(()=>{
    if(!draftKey)return;
    try{
      if(labels.length||!rows.length)sessionStorage.removeItem(draftKey);
      else sessionStorage.setItem(draftKey,encodeRegistrationDraft({rows,requestIds:requestIds.current}));
      setDraftSaved(rows.length>0&&!labels.length);
    }catch{setDraftSaved(false);setNotice('The queue could not be saved in this browser. Keep a copy of your ISBNs before signing in again.');}
  },[draftKey,rows,labels,busy]);

  const handleLookupPause=(cause:unknown)=>{
    if(cause instanceof CatalogCooldownError){autoImportPaused.current=true;setError(cause.message);return true;}
    if(!(cause instanceof StaffSignInRequiredError))return false;
    autoImportPaused.current=true;setAuthRequired(true);setError(cause.message);
    return true;
  };

  const downloadQueue=()=>{
    const text=rows.flatMap(row=>Array.from({length:row.quantity},()=>row.isbn)).join('\n');
    const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download='tankobonbon-queued-isbns.txt';link.click();URL.revokeObjectURL(url);
  };

  const signInAgain=async()=>{
    // Save synchronously before sign-out unmounts the dashboard.
    try{if(!draftKey)throw new Error('No draft owner');sessionStorage.setItem(draftKey,encodeRegistrationDraft({rows,requestIds:requestIds.current}));}
    catch{setError('Download your queued ISBNs before signing out. Browser storage is unavailable.');return;}
    const {error:signOutError}=await database().auth.signOut({scope:'local'});
    if(signOutError)setError('Could not open sign-in. Download your ISBNs, then reload the page.');
  };

  const checkCatalog = async(next:BulkBookRow[],version:number) => {
    const isbns=[...new Set(next.map(row=>normalizeBookIsbn(row.isbn)).filter(Boolean))];
    if(!isbns.length){if(queueVersion.current===version)setRows(next);return;}
    const found:ExistingBook[]=[];
    for(let i=0;i<isbns.length;i+=100){
      const result=await database().schema("sora_v2").from("books").select("book_id,isbn,title,series_name,volume_number,book_genre,book_type,age_rating,coverimage_url,archived_at,authors(author_firstname,author_lastname)").in("isbn",isbns.slice(i,i+100));
      if(result.error)throw result.error;
      found.push(...result.data as unknown as ExistingBook[]);
    }
    const archived=found.find(book=>book.archived_at);
    if(archived)throw new Error(`ISBN ${archived.isbn} is archived. Restore its volume in Book Management before adding copies.`);
    const known=new Map(found.map(book=>[normalizeBookIsbn(book.isbn),book]));
    if(queueVersion.current!==version)return;
    setRows(fillRepeatedBooks(next.map(row=>{
      const book=known.get(normalizeBookIsbn(row.isbn));
      return book?{...row,existingBookId:book.book_id,archived:!!book.archived_at,series_name:book.series_name||row.series_name,volume_number:book.volume_number==null?row.volume_number:String(book.volume_number),title:book.title,author:book.authors?`${book.authors.author_firstname} ${book.authors.author_lastname}`:row.author,genre:book.book_genre??row.genre,book_type:book.book_type,age_rating:normalizeAgeRating(book.age_rating),cover_image_url:book.coverimage_url??row.cover_image_url,reviewReasons:[],reviewed:true,metadataValidated:true}:{...row,existingBookId:undefined};
    })));
  };

  const loadText=async(text:string)=>{cancelledLookups.current.clear();setError("");setBusy(true);const version=++queueVersion.current;try{await checkCatalog(parseBookBatch(text).map(row=>({...row,queueId:crypto.randomUUID()})),version);setVisibleCount(100);setSelectedIds([]);requestIds.current=[];importedLookups.current.clear();autoImportPaused.current=false;setLookupFailures({});}catch(cause){setError(cause instanceof Error?cause.message:"Could not read the import.");}finally{setBusy(false);}};

  const fetchIsbn=async(isbn:string,quantity=1,recheck=false, deferProvider=false, waitUntil?:number):Promise<BulkBookRow>=>{
    const requestId=lookupIds.current.get(isbn)||crypto.randomUUID();
    lookupIds.current.set(isbn,requestId);
    const response=await retryCatalogLookup(()=>staffLookup({isbn,useAi:true,seriesBatch:true,forceAi:recheck}),{
      active:()=>lookupMounted.current&&!cancelledLookups.current.has(isbn)&&lookupIds.current.get(isbn)===requestId,
      onCooldown:setCooldownSeconds, deferProvider, waitUntil,
    });
    const result=await response.json() as LookupResponse;
    if(response.status===401)throw new StaffSignInRequiredError();
    if(!response.ok)throw new Error(result.error||"No metadata was found.");
    setAuthRequired(false);
    const meta=result.metadata||{};
    return {...emptyBulkRow(),isbn,quantity,diagnosticReport:result.diagnosticReport,seriesEvidence:result.seriesEvidence,unsupportedAgeRating:result.unsupportedAgeRating,title:meta.title||"",author:meta.author||"",original_title:meta.original_title||"",romanized_title:meta.romanized_title||"",alternative_titles:meta.alternative_titles||"",contributors:meta.contributors||"",series_name:meta.series_name||"",volume_number:meta.volume_number||"",publisher:meta.publisher||"",publication_date:meta.publication_date||"",imprint:meta.imprint||"",genre:cleanBookGenres(meta.genres||meta.genre||"").join(", "),tags:meta.themes||"",demographic:meta.demographic||"",description:meta.description||"",format:meta.format === "Digital" ? "Digital" : meta.binding || meta.format || "Physical",book_type:meta.book_type||"",age_rating:normalizeAgeRating(meta.age_rating),shelf_location:shelves[0]||"",cover_image_url:result.coverCandidates?.[0]||meta.cover_image_url,coverCandidates:result.coverCandidates,existingBookId:result.existingBookId??undefined,archived:result.archived,reviewReasons:result.reviewFields||[],reviewed:false,metadataValidated:!(result.reviewFields||[]).length};
  };

  const lookup=async()=>{
    if(busy)return;
    const entered=scan.split(/[\r\n,;]+/).map(normalizeBookIsbn).filter(Boolean);
    setError("");
    if(!entered.length)return;
    if(entered.length>500){setError("Scan or paste up to 500 ISBNs at a time.");return;}
    const invalid=entered.find(isbn=>!validBookIsbn(isbn));
    if(invalid){setError(`Invalid ISBN: ${invalid}. Check its digits and checksum.`);return;}
    const counts=new Map<string,number>();
    for(const isbn of entered)counts.set(isbn,(counts.get(isbn)||0)+1);
    for(const [isbn,count] of counts){
      const queued=rows.filter(row=>normalizeBookIsbn(row.isbn)===isbn).reduce((total,row)=>total+row.quantity,0);
      if(queued+count>100){setError(`ISBN ${isbn} would exceed 100 copies in this queue. Review or split its copy rows first.`);return;}
    }
    const existing=new Set(rows.map(row=>normalizeBookIsbn(row.isbn)));
    const newIsbns=[...counts.keys()].filter(isbn=>!existing.has(isbn));
    const batchIds=new Map(newIsbns.map(isbn=>{cancelledLookups.current.delete(isbn);const id=crypto.randomUUID();lookupIds.current.set(isbn,id);return [isbn,id] as const;}));
    requestIds.current=[];setNotice("");
    setRows(current=>{const updated=new Set<string>();return current.map(row=>{const isbn=normalizeBookIsbn(row.isbn);if(updated.has(isbn))return row;updated.add(isbn);return {...row,quantity:row.quantity+(counts.get(isbn)||0)};});});
    setScan("");
    if(!newIsbns.length)return;
    // Queue every scan before starting network requests so a lost session cannot drop unprocessed ISBNs.
    setRows(current=>[...current,...newIsbns.map(isbn=>({...emptyBulkRow(),queueId:batchIds.get(isbn),isbn,quantity:counts.get(isbn)||1,shelf_location:shelves[0]||""}))]);
    setBusy(true);setPendingIsbns(newIsbns);setCompletedLookups(0);
    try{
      // Each edition fans out to several APIs; one worker keeps provider traffic steady.
      let paused=false;
      const pending: {isbn:string;waitUntil?:number}[] = newIsbns.map(isbn=>({isbn}));
      for(const {isbn,waitUntil} of pending){
          if(paused)break;
          let deferred=false;
          const requestId=batchIds.get(isbn);
          if(lookupIds.current.get(isbn)!==requestId)continue;
          try{
            const row=await fetchIsbn(isbn,Math.min(100,counts.get(isbn)||1),false,waitUntil===undefined,waitUntil);
            if(lookupIds.current.get(isbn)===requestId)setRows(current=>fillRepeatedBooks(current.map(item=>item.queueId===requestId?{...row,queueId:requestId}:item)));
            setLookupFailures(current=>{const next={...current};delete next[isbn];return next;});
          }catch(cause){
            if(cause instanceof DeferredCatalogLookup){deferred=true;pending.push({isbn,waitUntil:cause.until});continue;}
            if(cause instanceof DOMException&&cause.name==="AbortError")continue;
            if(!(waitUntil && cause instanceof CatalogCooldownError) && handleLookupPause(cause))paused=true;
            const message=cause instanceof Error?cause.message:"Lookup failed";
            if(lookupIds.current.get(isbn)===requestId)setLookupFailures(current=>({...current,[isbn]:message}));
          }finally{if(!deferred){setCompletedLookups(current=>current+1);setPendingIsbns(current=>current.filter(value=>value!==isbn));}}
      }
    }catch(cause){setError(cause instanceof Error?cause.message:"Could not start the ISBN lookup.");}
    finally{setRows(current=>recoverBatchSeries(current));setEditingIndex(null);setBusy(false);setPendingIsbns([]);}
  };

  const retryMissingCovers=async()=>{
    if(busy)return;
    const missing=[...new Set(rows.filter(row=>!row.cover_image_url&&!row.existingBookId).map(row=>row.isbn))];
    setBusy(true);setError("");let cursor=0, recovered=0;
    try{await Promise.all(Array.from({length:Math.min(3,missing.length)},async()=>{while(cursor<missing.length){const isbn=missing[cursor++];try{const urls=await findEditionCovers(isbn);if(urls.length){recovered++;setRows(current=>current.map(row=>row.isbn===isbn&&!row.cover_image_url?{...row,cover_image_url:urls[0],coverCandidates:urls}:row));}}catch{/* Other queue entries keep their metadata. */}}}));setNotice(`Recovered covers for ${recovered} of ${missing.length} ISBNs. Review the selected images before saving.`);}finally{setBusy(false);}
  };

  const retryLookup=async(isbn:string)=>{
    if(busy)return;
    requestIds.current=[];
    setBusy(true);setPendingIsbns([isbn]);setCompletedLookups(0);
    try{
      const row=await fetchIsbn(isbn,1,true);
      setRows(current=>recoverBatchSeries(current.map(item=>normalizeBookIsbn(item.isbn)===isbn?mergeImportedMetadata(item,row):item)));
      setLookupFailures(current=>{const next={...current};delete next[isbn];return next;});
    }catch(cause){if(cause instanceof DOMException&&cause.name==="AbortError")return;handleLookupPause(cause);setLookupFailures(current=>({...current,[isbn]:cause instanceof Error?cause.message:"Lookup failed"}));setRows(current=>current.map(item=>normalizeBookIsbn(item.isbn)===isbn?{...item,reviewReasons:[...new Set([...(item.reviewReasons||[]),"metadata lookup failed"])],reviewed:false,metadataValidated:false}:item));}
    finally{setCompletedLookups(1);setPendingIsbns([]);setBusy(false);}
  };

  const enrichImported=async(reprocess=false)=>{
    if(busy)return;
    requestIds.current=[];
    const isbns=[...new Set(rows.filter(row=>!row.existingBookId&&validBookIsbn(row.isbn)&&(!reprocess||Boolean(row.reviewReasons?.length)||!row.title||!row.author||!row.genre||!row.book_type||!row.cover_image_url)).map(row=>normalizeBookIsbn(row.isbn)))].filter(isbn=>reprocess||!importedLookups.current.has(isbn)).slice(0,100);
    if(!isbns.length){setError("All valid new ISBNs in this import have been checked.");return;}
    setError("");setBusy(true);setPendingIsbns(isbns);setCompletedLookups(0);
    try{
      let paused=false;
      const pending: {isbn:string;waitUntil?:number}[] = isbns.map(isbn=>({isbn}));
      for(const {isbn,waitUntil} of pending){
          if(paused)break;
          let deferred=false;
          try{
            const found=await fetchIsbn(isbn,1,reprocess,waitUntil===undefined,waitUntil);
            setRows(current=>fillRepeatedBooks(current.map(row=>normalizeBookIsbn(row.isbn)===isbn?mergeImportedMetadata(row,found):row)));
            setLookupFailures(current=>{const next={...current};delete next[isbn];return next;});
          }catch(cause){
            if(cause instanceof DeferredCatalogLookup){deferred=true;pending.push({isbn,waitUntil:cause.until});continue;}
            if(cause instanceof DOMException&&cause.name==="AbortError")continue;if(!(waitUntil && cause instanceof CatalogCooldownError) && handleLookupPause(cause))paused=true;setLookupFailures(current=>({...current,[isbn]:cause instanceof Error?cause.message:"Lookup failed"}));setRows(current=>current.map(row=>normalizeBookIsbn(row.isbn)===isbn?{...row,reviewReasons:[...new Set([...(row.reviewReasons||[]),"metadata lookup failed"])],reviewed:false,metadataValidated:false}:row));}
          finally{if(!deferred){importedLookups.current.add(isbn);setCompletedLookups(current=>current+1);setPendingIsbns(current=>current.filter(value=>value!==isbn));}}
      }
    }catch(cause){autoImportPaused.current=true;setError(cause instanceof Error?cause.message:"Could not start metadata enrichment.");}
    finally{setRows(current=>recoverBatchSeries(current));setEditingIndex(null);setBusy(false);setPendingIsbns([]);}
  };

  useEffect(()=>{
    if(mode==="collection"&&!busy&&!autoImportPaused.current&&importRemaining>0&&rows.length>0)void enrichImported();
  // importedLookups is deliberately a ref: each completed batch causes a rows/busy update.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[mode,busy,rows,importRemaining]);

  const edit=(index:number,key:keyof BulkBookRow,value:string|number|boolean)=>{requestIds.current=[];setRows(current=>current.map((row,i)=>i===index?{...updateCatalogIdentity(row,key,value),editedFields:[...new Set([...(row.editedFields||[]),key])],...(key==="isbn"?{existingBookId:undefined,reviewed:false}:{})}:row));};
  const splitCopy=(index:number)=>setRows(current=>{const source=current[index];if(!source)return current;requestIds.current=[];const copy={...source,queueId:crypto.randomUUID(),quantity:1,shelf_location:""};return source.quantity===1?[...current.slice(0,index+1),copy,...current.slice(index+1)]:current.flatMap((row,i)=>i===index?[{...row,quantity:row.quantity-1},copy]:[row]);});

  const submit=async()=>{
    setError("");setShowErrors(true);
    if(!rows.length||copies>5000){setError("Register between 1 and 5,000 physical copies per session.");return;}
    const invalid=rows.findIndex(row=>bulkRowError(row));if(invalid>=0){setError(`Item ${invalid+1}: ${bulkRowError(rows[invalid])}`);return;}
    const entries=expandBookQuantities(rows);const chunks=Array.from({length:Math.ceil(entries.length/100)},(_,i)=>entries.slice(i*100,i*100+100));
    while(requestIds.current.length<chunks.length)requestIds.current.push(crypto.randomUUID());
    setBusy(true);
    try{
      const saved:BookLabel[]=[];
      const ok=await run(async()=>{
        for(let i=0;i<chunks.length;i++){
          setProgress(`Registering batch ${i+1} of ${chunks.length}...`);
          const result=await database().schema("sora_v2").rpc("admin_register_books_idempotent",{p_request_id:requestIds.current[i],p_entries:chunks[i].map(row=>({isbn:normalizeBookIsbn(row.isbn),title:row.title,author:row.author,genre:catalogGenreSummary(row.genre),book_type:row.book_type,age_rating:row.age_rating,shelf_location:row.shelf_location,condition_notes:row.condition_notes||null,acquisition_date:row.acquisition_date||registrationDate(),cover_image_url:row.cover_image_url||null,metadata:{original_title:row.original_title||null,romanized_title:row.romanized_title||null,alternative_titles:row.alternative_titles||null,contributors:row.contributors||null,series_name:row.series_name||null,volume_number:row.volume_number||null,publisher:row.publisher||null,publication_date:row.publication_date||null,imprint:row.imprint||null,themes:row.tags.trim()||null,demographic:row.demographic||null,description:row.description||null,format:row.format||"Physical",genres:cleanBookGenres(row.genre)}}))});
          if(result.error){setError(result.error.message);return result;}saved.push(...result.data as BookLabel[]);
        }
        return {error:null};
      },`${entries.length} physical ${entries.length===1?"copy":"copies"} registered`);
      if(ok)setLabels(saved);
    }catch(cause){setError(cause instanceof Error?cause.message:"Could not register the books.");}finally{setBusy(false);setProgress("");}
  };

  const downloadTemplate=()=>{const url=URL.createObjectURL(new Blob([bookImportTemplate],{type:"text/csv;charset=utf-8"}));const link=document.createElement("a");link.href=url;link.download="tankobonbon-book-import-template.csv";link.click();URL.revokeObjectURL(url);};

  const removeQueued=(target:{ids:string[];pending:string[]})=>{
    if(progress)throw new Error("Wait for registration to finish before changing the queue.");
    const removed=new Set(target.ids);
    for(const row of rows.filter(item=>item.queueId&&removed.has(item.queueId))){if(!rows.some(item=>item.queueId&&!removed.has(item.queueId)&&normalizeBookIsbn(item.isbn)===normalizeBookIsbn(row.isbn))){lookupIds.current.delete(normalizeBookIsbn(row.isbn));cancelledLookups.current.add(normalizeBookIsbn(row.isbn));}}
    for(const isbn of target.pending){lookupIds.current.delete(isbn);cancelledLookups.current.add(isbn);}
    if(target.ids.length===rows.length&&target.pending.length===pendingIsbns.length)queueVersion.current++;
    setRows(current=>removeQueuedRows(current,removed));
    setPendingIsbns(current=>current.filter(isbn=>!target.pending.includes(isbn)));
    setSelectedIds([]);setEditingIndex(null);requestIds.current=[];
    setNotice(`${target.ids.length+target.pending.length} queued ${target.ids.length+target.pending.length===1?"book was":"books were"} removed. No catalog records were changed.`);
  };
  const removalRow=removing?.ids.length===1?rows.find(row=>row.queueId===removing.ids[0]):undefined;

  return createPortal(<div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#3b281b]/55 p-2 backdrop-blur-sm"><section role="dialog" aria-modal="true" aria-labelledby="bulk-add-title" className="flex h-[min(96dvh,900px)] w-full max-w-[720px] flex-col overflow-hidden rounded-2xl border border-[#d89b39] bg-[#fffaf1] text-[#54341f] shadow-[0_24px_80px_rgba(67,37,18,.28)]">
    <header className="flex shrink-0 items-start justify-between gap-4 border-b border-[#efd8b5] px-4 py-4 sm:px-5"><div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#b9481b]">Catalogue · Bulk registration</p><h2 id="bulk-add-title" className="mt-1 font-serif text-2xl leading-none">Bulk Add Books</h2><span className="mt-1 block text-[10px] text-[#957a65]">AI-assisted metadata</span><p className="mt-1.5 text-xs text-[#8a6e58]">Register multiple volumes in one session.</p></div><button aria-label="Close bulk registration" onClick={close} disabled={busy} className="rounded-xl p-2 text-[#54341f] hover:bg-[#f4e6d3]"><X size={18}/></button></header>
    {labels.length?<div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 sm:px-5"><Success labels={labels} close={close}/></div>:<>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 sm:px-5" inert={!draftReady} aria-busy={!draftReady}>
      {!draftReady&&<p role="status" className="mt-3 text-xs">Loading your registration queue...</p>}
      {authRequired&&<div role="alert" className="mt-3 rounded-xl border border-[#e6bc8b] bg-[#fff1df] p-3 text-xs text-[#794522]"><b>Sign in to resume metadata lookup</b><p className="mt-1">{draftSaved?'Your queue is saved in this tab. After signing in, reopen Bulk Add and choose Recheck incomplete books.':'Download your queued ISBNs before signing in again.'}</p><div className="mt-2 flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={()=>void signInAgain()} className="rounded-lg bg-[#a23d13] px-3 py-2 font-bold text-white disabled:opacity-50">Sign in again</button><button type="button" onClick={downloadQueue} className="rounded-lg border border-[#c98a45] px-3 py-2 font-bold">Download queued ISBNs</button></div></div>}
      <div className="mt-3 grid grid-cols-2 gap-2"><ModeButton active={mode==="collection"} onClick={()=>setMode("collection")}><Upload size={14}/>Import Existing Collection</ModeButton><ModeButton active={mode==="new"} onClick={()=>setMode("new")}><ScanLine size={14}/>Register New Books</ModeButton></div>
      {mode==="collection"?<div className="mt-3 grid gap-3 rounded-xl border border-[#ead3b2] bg-[#fffdf8] p-3 sm:grid-cols-2"><label className="text-xs"><b>Upload CSV or TSV</b><span className="mt-1 block text-[11px] text-[#957a65]">Up to 5,000 rows. Quantity can represent copies.</span><input type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" disabled={busy} className="mt-3 block w-full text-[11px]" onChange={async event=>{const file=event.target.files?.[0];if(file)await loadText(await file.text());}}/><button type="button" onClick={downloadTemplate} className="mt-3 flex items-center gap-1 text-[11px] font-bold text-[#b9481b]"><Download size={13}/>Download template</button></label><div><label className="text-xs font-bold">Paste spreadsheet data<textarea rows={4} value={paste} onChange={event=>setPaste(event.target.value)} className={`${field} mt-1 font-mono text-[11px]`} placeholder="isbn,title,author,genre,quantity,shelf"/></label><button disabled={busy||!paste.trim()} onClick={()=>void loadText(paste)} className="mt-2 rounded-xl border border-[#d5aa6c] px-3 py-2 text-xs font-bold disabled:opacity-50">Load pasted rows</button></div></div>:<div className="mt-3"><div className="flex items-start gap-2"><div className="relative flex-1"><ScanLine className="absolute left-3 top-3 text-[#a98569]" size={15}/><textarea autoFocus aria-label="Scan, enter, or paste ISBNs" value={scan} rows={2} disabled={busy} onChange={event=>setScan(event.target.value)} onKeyDown={event=>{if(event.key==="Enter"&&!event.shiftKey){event.preventDefault();void lookup();}}} className={`${field} resize-y pl-9`} placeholder="Scan an ISBN or paste multiple ISBNs, one per line or comma-separated"/></div><button disabled={busy||!scan.trim()} onClick={()=>void lookup()} className="min-h-11 shrink-0 rounded-xl bg-[#b63f12] px-3 text-xs font-bold text-white shadow-sm disabled:opacity-50 sm:px-4"><Plus className="mr-1 inline" size={15}/>Add to queue</button></div><p className="mt-1.5 text-[11px] text-[#8a6e58]">Press Enter to scan continuously. Use Shift+Enter for a new line, or paste up to 500 ISBNs.</p></div>}
      {mode==="collection"&&rows.length>0&&importRemaining>0&&<div role="status" className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#ead3b2] bg-[#fff7e9] p-3 text-[11px] text-[#795a42]"><span>{autoImportPaused.current?"Metadata checks paused.":"Checking"} {importRemaining} remaining ISBN{importRemaining===1?"":"s"}{autoImportPaused.current?"":" in the background."}</span>{autoImportPaused.current&&<button type="button" onClick={()=>{autoImportPaused.current=false;void enrichImported();}} className="rounded-lg border border-[#c98a45] px-3 py-2 font-bold text-[#8a481d]">Retry checks</button>}</div>}
      {cooldownSeconds>0&&<div role="status" className="mt-3 rounded-xl border border-[#e2bc76] bg-[#fff3d8] p-3 text-xs text-[#795329]"><b>Waiting for the book information service</b><p className="mt-1">Retrying automatically in {cooldownSeconds} seconds. Your queued books are kept.</p></div>}
      {busy&&pendingIsbns.length>0&&<LookupActivity completed={completedLookups} total={completedLookups+pendingIsbns.length}/>}{rows.some(row=>!row.existingBookId&&(Boolean(row.reviewReasons?.length)||!row.title||!row.author||!row.genre||!row.book_type))&&<button type="button" disabled={busy} onClick={()=>void enrichImported(true)} className="mt-2 rounded-lg border border-[#c98a45] px-3 py-2 text-[11px] font-bold text-[#8a481d] disabled:opacity-50">Recheck incomplete books</button>}
      {rows.length>1&&<div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-[#ead3b2] bg-[#fffdf8] p-2.5 text-xs"><label htmlFor="bulk-shelf" className="font-bold">Assign shelf to all</label><select id="bulk-shelf" value={bulkShelf} onChange={event=>setBulkShelf(event.target.value)} className="rounded-lg border border-[#d5aa6c] bg-white px-2 py-2"><option value="">Choose shelf</option>{shelves.map(shelf=><option key={shelf}>{shelf}</option>)}</select><button type="button" disabled={busy||!bulkShelf} onClick={()=>{requestIds.current=[];setRows(current=>current.map(row=>({...row,shelf_location:bulkShelf})));}} className="rounded-lg border border-[#d5aa6c] px-3 py-2 font-bold text-[#8a481d] disabled:opacity-50">Apply to all</button></div>}
      <button type="button" disabled={busy||!rows.some(row=>!row.archived&&!row.reviewed)} onClick={()=>setReviewAllOpen(true)} className="mr-2 mt-3 min-h-11 rounded-lg border border-[#c98a45] px-4 text-xs font-bold disabled:opacity-50">Mark all reviewed</button>
      <button type="button" disabled={busy} onClick={()=>void retryMissingCovers()} className="mt-3 min-h-10 rounded-lg border border-[#c98a45] px-3 text-xs font-bold disabled:opacity-50">Retry Missing Covers</button>
      <div className="mt-3 grid grid-cols-3 border-b border-[#ead3b2] pb-3 text-xs"><Stat value={copies} label="Total copies"/><Stat value={readyCount} label="Ready" tone="text-[#16855b]"/><Stat value={invalidCount} label="Needs review" tone="text-[#c45118]"/></div>
      {(rows.length>0||pendingIsbns.length>0)&&<div className="flex flex-wrap items-center gap-2 border-b border-[#ead3b2] py-2 text-xs"><label className="flex min-h-10 items-center gap-2"><input type="checkbox" disabled={Boolean(progress)} aria-label="Select all queued books" checked={rows.length>0&&rows.every(row=>Boolean(row.queueId&&selectedIds.includes(row.queueId)))} onChange={event=>setSelectedIds(event.target.checked?rows.map(row=>row.queueId!).filter(Boolean):[])} /> Select all</label><span className="text-[#86684e]">{selectedIds.length} selected</span><button type="button" disabled={!selectedIds.length||Boolean(progress)} onClick={()=>setRemoving({ids:selectedIds,pending:[]})} className="min-h-10 rounded-lg border border-rose-300 px-3 font-semibold text-rose-700 disabled:opacity-40">Remove selected</button><button type="button" disabled={Boolean(progress)} onClick={()=>setRemoving({ids:rows.map(row=>row.queueId!).filter(Boolean),pending:pendingIsbns})} className="min-h-10 rounded-lg border border-rose-300 px-3 font-semibold text-rose-700 disabled:opacity-40">Clear queue</button></div>}
      {notice&&<p role="status" className="mt-2 text-xs text-emerald-700">{notice}</p>}
      <div className="my-3 flex flex-wrap items-center gap-2 text-xs"><label>Rating for selected books<AgeRatingSelect value={bulkRating} disabled={busy} onChange={setBulkRating} className="ml-2 rounded-lg border border-[#dfc6a3] bg-white p-2"/></label><button type="button" disabled={busy||!bulkRating||!selectedIds.length} onClick={()=>{requestIds.current=[];setRows(current=>assignMissingQueueRatings(current,new Set(selectedIds),bulkRating));setNotice('Assigned the chosen rating only to selected unrated books. Existing ratings were preserved.');}} className="min-h-10 rounded-lg border border-[#c98a45] px-3 font-bold disabled:opacity-50">Set missing ratings</button></div><div>{rows.length===0&&!pendingIsbns.length?<div className="border-b border-[#ead3b2] py-10 text-center text-xs text-[#9b8069]">{mode==="collection"?"Upload or paste a spreadsheet to preview the collection.":"Scan the first ISBN to start the registration queue."}</div>:<>{rows.slice(0,visibleCount).map((row,index)=><QueueCard key={row.queueId||`${row.isbn}-${index}`} row={row} loading={pendingIsbns.includes(normalizeBookIsbn(row.isbn))} index={index} shelves={shelves} showError={showErrors} expanded={editingIndex===index} toggle={()=>setEditingIndex(current=>current===index?null:index)} edit={edit} selected={Boolean(row.queueId&&selectedIds.includes(row.queueId))} select={()=>setSelectedIds(current=>row.queueId?(current.includes(row.queueId)?current.filter(id=>id!==row.queueId):[...current,row.queueId]):current)} remove={()=>setRemoving({ids:row.queueId?[row.queueId]:[],pending:[]})} split={()=>splitCopy(index)} lookupError={lookupFailures[normalizeBookIsbn(row.isbn)]} retry={()=>void retryLookup(normalizeBookIsbn(row.isbn))} confirmReview={()=>setRows(current=>current.map((item,i)=>i===index?{...item,reviewed:true}:item))}/>)}{rows.length>visibleCount&&<button type="button" onClick={()=>setVisibleCount(current=>current+100)} className="w-full border-b border-[#ead3b2] py-3 text-xs font-bold text-[#9f3713]">Show next 100 · {rows.length-visibleCount} remaining</button>}{pendingIsbns.filter(isbn=>!rows.some(row=>normalizeBookIsbn(row.isbn)===isbn)).map(isbn=><p key={isbn} className="flex items-center gap-2 border-b border-[#ead3b2] py-3 text-xs text-[#795a42]"><LoaderCircle size={14} className="motion-safe:animate-spin"/>Processing ISBN {isbn}<button type="button" onClick={()=>setRemoving({ids:[],pending:[isbn]})} className="ml-auto min-h-10 rounded-lg border border-rose-300 px-3 text-rose-700">Remove</button></p>)}</>}</div>
      {error&&<p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      </div>
      <footer className="flex shrink-0 flex-col gap-2 border-t border-[#ead3b2] bg-[#fffaf1] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"><p className="text-[11px] text-[#745944]">{invalidCount?`${invalidCount} ${invalidCount===1?"item requires":"items require"} review before registration.`:"Ready to register. Each copy gets a unique barcode."}</p><button disabled={busy||!rows.length} onClick={()=>void submit()} className="rounded-xl bg-[#b63f12] px-4 py-3 text-xs font-bold text-white shadow-sm disabled:opacity-50 sm:shrink-0">{busy?<><LoaderCircle className="mr-2 inline animate-spin" size={15}/>{progress||(cooldownSeconds?`Waiting ${cooldownSeconds}s...`:"Checking...")}</>:"Review & register"}</button></footer>
    </>}
    {reviewAllOpen&&<ConfirmRemoval title="Mark all queued books as reviewed?" description="Confirm that you have checked the imported titles, creators, volumes, age ratings, genres, and covers. Missing required fields and archived editions still need correction before registration." detail={`${rows.filter(row=>!row.archived&&!row.reviewed).length} queued books awaiting review`} confirmLabel="Mark all reviewed" intent="restore" onClose={()=>setReviewAllOpen(false)} onConfirm={()=>{requestIds.current=[];setRows(current=>markAllBooksReviewed(current));setError("");}}/>}
    {removing&&<ConfirmRemoval title={removing.ids.length+removing.pending.length===1?"Remove this book from the registration queue?":`Remove ${removing.ids.length+removing.pending.length} queued books?`} description="Only this registration queue will change. Existing catalog records and physical inventory stay intact." name={removalRow?.title} author={removalRow?.author} cover={removalRow?.cover_image_url} detail={removalRow?`${removalRow.volume_number?`Volume ${removalRow.volume_number} · `:""}${removalRow.quantity} physical ${removalRow.quantity===1?"copy":"copies"}`:`${removing.ids.length+removing.pending.length} queued ${removing.ids.length+removing.pending.length===1?"book":"books"}`} confirmLabel={removing.ids.length+removing.pending.length===1?"Remove book":"Remove books"} onConfirm={()=>removeQueued(removing)} onClose={()=>setRemoving(null)}/>}
  </section></div>, document.body);
}

function ModeButton({active,onClick,children}:{active:boolean;onClick:()=>void;children:ReactNode}){return <button type="button" onClick={onClick} className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs ${active?"border-[#c55a22] bg-[#fff1dc] font-bold text-[#9f3713] shadow-sm":"border-[#dfc39c] bg-[#fffdf8] text-[#6f513b]"}`}>{children}</button>}
function Stat({value,label,tone=""}:{value:number;label:string;tone?:string}){return <div><span className="block text-[11px] text-[#7c6049]">{label}</span><b className={`mt-1 block text-base font-semibold ${tone}`}>{value}</b></div>}
function Success({labels,close}:{labels:BookLabel[];close:()=>void}){return <div className="mt-4 space-y-3"><div className="rounded-xl border border-[#a7cfb8] bg-[#eef9f2] p-3"><h3 className="font-serif text-lg font-bold text-[#39624b]">Registration complete</h3><p className="mt-1 text-xs text-[#627466]">Saved {labels.length} physical copies. Each copy has its own unique barcode.</p></div><div className="max-h-64 overflow-y-auto rounded-xl border border-[#ead3b2] bg-[#fffdf8] p-3 text-xs">{labels.map(label=><p key={label.copy_id} className="border-b border-[#f0dfc7] py-2 last:border-0"><b>{label.title}</b> · Copy {label.copy_number} · {label.barcode}</p>)}</div><div className="flex gap-2"><button onClick={()=>printBookLabels(labels)} className="flex items-center gap-2 rounded-xl bg-[#b63f12] px-4 py-3 text-xs font-bold text-white"><Printer size={15}/>Print all copy barcodes</button><button onClick={close} className="rounded-xl border border-[#d5aa6c] bg-white px-4 py-3 text-xs font-bold">Done</button></div></div>}

function QueueCard({row,loading=false,index,shelves,showError,expanded,toggle,edit,selected,select,remove,split,lookupError,retry,confirmReview}:{row:BulkBookRow;loading?:boolean;index:number;shelves:string[];showError:boolean;expanded:boolean;toggle:()=>void;edit:(index:number,key:keyof BulkBookRow,value:string|number|boolean)=>void;selected:boolean;select:()=>void;remove:()=>void;split:()=>void;lookupError?:string;retry:()=>void;confirmReview:()=>void}){
  if(loading)return <article role="status" aria-label={`Retrieving ISBN ${row.isbn}`} className="flex min-h-32 items-center gap-4 border-b border-[#ead3b2] py-4"><div className="h-24 w-16 shrink-0 rounded-lg bg-[#eadcc6] motion-safe:animate-pulse"/><div className="flex-1 space-y-3"><p className="flex items-center gap-2 text-xs text-[#795a42]"><LoaderCircle size={14} className="motion-safe:animate-spin"/>Retrieving ISBN {row.isbn}</p><div className="h-3 w-4/5 rounded bg-[#eadcc6] motion-safe:animate-pulse"/><div className="h-3 w-3/5 rounded bg-[#eadcc6] motion-safe:animate-pulse"/></div></article>;
  const issue=bulkRowError(row);
  const catalogLocked=!!row.existingBookId;
  return <article className={`border-b border-[#ead3b2] py-3 ${showError&&issue?"bg-[#fff1ec]":""}`}>
    <div className="flex items-center gap-3">
      <input type="checkbox" checked={selected} onChange={select} aria-label={`Select ${row.title||row.isbn} for removal`} className="h-4 w-4 shrink-0 accent-[#a83d12]" />
      <QueueCover row={row} onLoaded={url=>edit(index,"cover_image_url",url)} />
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-xs font-bold text-[#54341f]" title={row.title || row.isbn}>{row.title || row.isbn}</p>
        {row.author && <p className="mt-1 line-clamp-2 text-[10px] text-[#856a55]">{row.author}</p>}
        <p className="mt-1 break-words text-[10px] text-[#765640]">
          {[row.book_type && row.book_type !== "Other" ? row.book_type : "", row.isbn ? "ISBN " + row.isbn : ""].filter(Boolean).join(" \u00b7 ")}
        </p>
        <p className={`mt-1 text-[10px] ${issue || lookupError ? "text-[#a33b17]" : "text-[#16855b]"}`}>{lookupError ? "Lookup failed" : issue || "Ready to register"}</p>
      </div>
      <div className="grid grid-cols-2 gap-4 text-center text-[10px]"><div><span className="block text-[#856a55]">Copies</span><b className="mt-1 block text-xs">{row.quantity}</b></div><div><span className="block text-[#856a55]">Shelf</span><b className="mt-1 block text-xs font-normal">{row.shelf_location||"Unassigned"}</b></div></div>
      <button aria-label={`Edit ${row.title||"item"}`} onClick={toggle} className="rounded-xl p-2 text-[#87583a] hover:bg-[#f4e6d3]"><Pencil size={14}/></button>
      <button type="button" aria-label={`Remove ${row.title||row.isbn} from queue`} onClick={remove} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-rose-700 hover:bg-rose-50"><Trash2 size={15}/></button>
    </div>
    <EnrichmentDiagnostics value={row.diagnosticReport}/>
    {row.existingBookId && <ExistingEditionEditor bookId={row.existingBookId} onSaved={retry} />}
    {row.archived && row.existingBookId && <ArchivedEditionNotice title={row.title} author={row.author} cover={row.cover_image_url} isbn={row.isbn} bookId={row.existingBookId} onRestored={()=>edit(index,"archived",false)} />}
    {lookupError&&<div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-[#fff0e8] px-3 py-2 text-[11px] text-[#9a3515]"><span>{lookupError}</span><button type="button" onClick={retry} className="shrink-0 rounded-lg border border-[#cb8c68] px-2 py-1 font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a83d12]">Retry</button></div>}
    {!catalogLocked&&!expanded&&<label className="mt-2 flex items-center gap-2 text-[11px] text-[#765640]">Age rating<AgeRatingSelect ariaLabel={`Age rating for ${row.title||row.isbn}`} value={row.age_rating} disabled={row.unsupportedAgeRating} onChange={value=>edit(index,"age_rating",value)} className="min-h-10 rounded-lg border border-[#dfc6a3] bg-white px-2"/></label>}
    {expanded&&<div className="mt-3 rounded-2xl border border-[#e5cda9] bg-[#fffdf8] p-4 shadow-sm">
      {row.reviewReasons?.length&&!row.reviewed?<div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e8bd95] bg-[#fff3e8] p-3 text-xs"><span>Check {row.reviewReasons.join(", ")} against the printed book.</span><button type="button" onClick={confirmReview} className="rounded-lg bg-[#a83d12] px-3 py-2 font-bold text-white">Mark reviewed</button></div>:null}
      <p className="mb-3 font-serif text-base text-[#65432d]">Catalog details</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="ISBN" value={row.isbn} onChange={value=>edit(index,"isbn",value)}/><Input label="Title *" value={row.title} disabled={catalogLocked} onChange={value=>edit(index,"title",value)}/>
        <Input label="Author *" value={row.author} disabled={catalogLocked} onChange={value=>edit(index,"author",value)}/><label className="text-[10px] font-bold uppercase tracking-[.12em] text-[#765640]">Series<SeriesSelector value={row.series_name} bookType={row.book_type} disabled={catalogLocked} onChange={value=>edit(index,"series_name",value)} className={`${field} mt-1 disabled:bg-[#f3eadf]`} /></label>
        <Input label="Volume" value={row.volume_number} disabled={catalogLocked} onChange={value=>edit(index,"volume_number",value)}/><Input label="Original title" value={row.original_title} disabled={catalogLocked} placeholder="Native-language title" onChange={value=>edit(index,"original_title",value)}/>
        <Input label="Romanized title" value={row.romanized_title} disabled={catalogLocked} onChange={value=>edit(index,"romanized_title",value)}/><Input label="Alternative titles (separate with semicolons)" value={row.alternative_titles||""} disabled={catalogLocked} onChange={value=>edit(index,"alternative_titles",value)}/><Input label="Publisher" value={row.publisher} disabled={catalogLocked} onChange={value=>edit(index,"publisher",value)}/>
        <Input label="Publication date" value={row.publication_date} disabled={catalogLocked} placeholder="YYYY-MM-DD or year" onChange={value=>edit(index,"publication_date",value)}/><Input label="Imprint" value={row.imprint} disabled={catalogLocked} onChange={value=>edit(index,"imprint",value)}/>
        <Input label="Contributors" value={row.contributors} disabled={catalogLocked} placeholder="Illustrator, translator, editor" onChange={value=>edit(index,"contributors",value)}/><Input label="Genres *" value={row.genre} disabled={catalogLocked} placeholder="Adventure, Fantasy" onChange={value=>edit(index,"genre",value)}/>
        <Input label="Themes" value={row.tags} disabled={catalogLocked} placeholder="Friendship, found family" onChange={value=>edit(index,"tags",value)}/><Input label="Demographic" value={row.demographic} disabled={catalogLocked} placeholder="e.g. Shonen" onChange={value=>edit(index,"demographic",value)}/>
        <label className="text-[10px] font-bold uppercase tracking-[.12em] text-[#765640]">Age rating *<AgeRatingSelect value={row.age_rating} disabled={catalogLocked} onChange={value=>edit(index,"age_rating",value)} className={`${field} mt-1 disabled:bg-[#f3eadf] disabled:text-[#9d8877]`} required/></label><label className="text-[10px] font-bold uppercase tracking-[.12em] text-[#765640]">Book type<select value={row.book_type} disabled={catalogLocked} onChange={event=>edit(index,"book_type",event.target.value)} className={`${field} mt-1`}><option value="">Select book type</option><option>Manga</option><option>Light Novel</option><option>Adult Manga</option></select></label>
        <Input label="Cover image URL" value={row.cover_image_url||""} disabled={catalogLocked} onChange={value=>edit(index,"cover_image_url",value)}/>
      </div>
      <Textarea label="Synopsis" value={row.description} disabled={catalogLocked} placeholder="Description shown on the book detail screen..." onChange={value=>edit(index,"description",value)}/>
      {!catalogLocked && <CoverFinder isbn={row.isbn} onSelect={url=>edit(index,"cover_image_url",url)} />}
      {!catalogLocked && <QueueCoverUpload onUploaded={url => edit(index,"cover_image_url",url)} />}
      <p className="mb-3 mt-5 font-serif text-base text-[#65432d]">Physical copy</p>
      <div className="grid gap-3 sm:grid-cols-2"><Input label="Copies" value={String(row.quantity)} type="number" onChange={value=>edit(index,"quantity",Number(value))}/><label className="text-[10px] font-bold uppercase tracking-[.12em] text-[#765640]">Shelf<select value={row.shelf_location} onChange={event=>edit(index,"shelf_location",event.target.value)} className={`${field} mt-1`}><option value="">Select shelf</option>{shelves.map(value=><option key={value}>{value}</option>)}</select></label><label className="text-[10px] font-bold uppercase tracking-[.12em] text-[#765640]">Condition<BookConditionSelect value={row.condition_notes||""} onChange={value=>edit(index,"condition_notes",value)} className={`${field} mt-1`}/></label><label className="text-[10px] font-bold uppercase tracking-[.12em] text-[#765640]">Acquisition date<input type="date" value={row.acquisition_date||registrationDate()} onChange={event=>edit(index,"acquisition_date",event.target.value)} className={`${field} mt-1`}/><span className="mt-1 block font-normal normal-case tracking-normal">Defaults to the registration date. Change for older stock.</span></label></div>
      <div className="mt-4 flex flex-wrap justify-between gap-2"><button onClick={split} className="text-[10px] font-bold text-[#b9481b]">Assign one copy to another shelf</button></div>
    </div>}
  </article>;
}
function QueueCoverUpload({ onUploaded }: { onUploaded: (url: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function upload(file: File | undefined) {
    if (!file || busy) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError("Choose a JPG, PNG, or WebP image up to 5 MB."); return;
    }
    setBusy(true); setError("");
    try {
      const extension = file.type === "image/jpeg" ? "jpg" : file.type === "image/png" ? "png" : "webp";
      const result = await database().storage.from("book-covers").upload(`${crypto.randomUUID()}.${extension}`, file, { contentType: file.type, cacheControl: "3600" });
      if (result.error) throw result.error;
      onUploaded(database().storage.from("book-covers").getPublicUrl(result.data.path).data.publicUrl);
    } catch { setError("Cover upload failed. Check your staff access and the book-covers storage bucket, then try again."); }
    finally { setBusy(false); }
  }
  return <div className="mt-3 rounded-xl border border-[#e5cda9] bg-[#fffaf1] p-3 text-xs text-[#765640]">
    <label className="block font-bold">{busy ? "Uploading cover…" : "Upload this edition’s cover"}<input type="file" disabled={busy} accept="image/jpeg,image/png,image/webp" className="mt-2 block w-full min-w-0" onChange={event => { void upload(event.target.files?.[0]); event.target.value = ""; }} /></label>
    <p className="mt-2">Use a cover photo or image you are allowed to upload. Match the volume and edition. JPG, PNG, or WebP, up to 5 MB.</p>
    {error && <p role="alert" className="mt-2 text-rose-700">{error}</p>}
  </div>;
}
function QueueCover({ row, onLoaded }: { row: BulkBookRow; onLoaded: (url: string) => void }) {
  const [failed, setFailed] = useState<string[]>([]);
  const candidates = [...new Set([row.cover_image_url, ...(row.coverCandidates ?? [])].filter((url): url is string => !!url))];
  const source = candidates.find(url => !failed.includes(url));
  return <div className="relative flex h-[72px] w-12 shrink-0 items-center justify-center overflow-hidden rounded-md border border-[#ead3b2] bg-[#f8ead8]" title={source ? row.title : "Cover unavailable. Open Edit to upload a cover or enter an image URL."}>
    <BookOpen size={15} className="text-[#a66b3e]" />
    {source && <img key={source} src={source} alt={`${row.title || "Book"} cover`} loading="lazy" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-contain" onLoad={() => { if (source !== row.cover_image_url && !row.existingBookId) onLoaded(source); }} onError={() => setFailed(urls => [...urls, source])} />}
  </div>;
}
function Input({label,value,onChange,disabled=false,type="text",placeholder=""}:{label:string;value:string;onChange:(value:string)=>void;disabled?:boolean;type?:string;placeholder?:string}){return <label className="text-[10px] font-bold uppercase tracking-[.12em] text-[#765640]">{label}<input type={type} value={value} disabled={disabled} placeholder={placeholder} onChange={event=>onChange(event.target.value)} className={`${field} mt-1 disabled:bg-[#f3eadf] disabled:text-[#9d8877]`}/></label>}
function Textarea({label,value,onChange,disabled=false,placeholder=""}:{label:string;value:string;onChange:(value:string)=>void;disabled?:boolean;placeholder?:string}){return <label className="mt-3 block text-[10px] font-bold uppercase tracking-[.12em] text-[#765640]">{label}<textarea rows={4} value={value} disabled={disabled} placeholder={placeholder} onChange={event=>onChange(event.target.value)} className={`${field} mt-1 resize-y disabled:bg-[#f3eadf] disabled:text-[#9d8877]`}/></label>}
