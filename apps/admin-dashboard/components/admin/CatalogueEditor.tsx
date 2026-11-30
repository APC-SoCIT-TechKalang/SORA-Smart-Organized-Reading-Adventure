"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BookOpen, ChevronRight, Layers3, MoreHorizontal, PackageOpen, PencilLine, Plus, Search, X } from "lucide-react";
import { database, errorMessage } from "../../lib/supabase";
import { ageRatingLabel } from "../../lib/age-rating";
import { printBookLabels } from "./BookBarcodeLabels";
import { EditCopyLocation, EditOneCopy, RegisterCopy } from "./EditCopyLocation";
import { EditBookCover } from "./EditBookCover";
import { BulkEditVolumes } from "./BulkEditVolumes";
import { BookArchiveManager } from "./BookArchiveManager";
import { InventoryAlerts } from "./InventoryAlerts";
import { ReturnCartStation } from "./ReturnCartStation";
import { ConfirmRemoval } from "./ConfirmRemoval";
import { normalizeGenreLabels } from "../../../../shared/catalog-genres";
import { projectCopy, type Book, type Copy } from "./dashboard-data";
import {
  catalogueViews, emptyFilters, inventoryStatuses, readCataloguePage, readCatalogueSummary,
  readCatalogueVolumes, readReturnCart, readVolumeCopies, statusLabel, statusStyle,
  type CatalogueFilters, type CatalogueRow, type CatalogueView, type CopyRow, type VolumeDetail,
} from "./catalogue-workspace-data";

type Run = Parameters<typeof EditCopyLocation>[0]["run"];
type Props = {
  revision: number;
  run: Run;
  setDrawer: (value: boolean) => void;
  setBulkDrawer: (value: boolean) => void;
  shelveCopy: (copyId: number) => Promise<boolean>;
};
type Selection = { group: string; title: string; bookId?: number };
type Action = { kind: "edit" | "register" | "bulk"; book: Book } | { kind: "copy"; row: CopyRow };
type Removal = { action: "archive" | "restore" | "delete_book" | "withdraw_copy" | "delete_copy"; bookId: number; copyId?: number; title: string; author: string; cover?: string | null; detail: string; copies?: number };

function useResource<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const request = useRef<AbortController | null>(null);
  const retry = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setState(previous => ({ data: previous.data, loading: true }));
    try {
      const data = await load(controller.signal);
      if (controller.signal.aborted) return false;
      setState({ data, loading: false });
      return true;
    } catch (cause) {
      if (!controller.signal.aborted) setState(previous => ({ data: previous.data, error: errorMessage(cause), loading: false }));
      return false;
    }
  }, [load]);
  useEffect(() => {
    void retry();
    return () => request.current?.abort();
  }, [retry]);
  return { ...state, retry };
}

function RequestFeedback({ loading, error, retry }: { loading: boolean; error?: string; retry: () => void }) {
  if (error) return <div role="alert" className="flex flex-wrap items-center gap-3 px-4 py-4 text-sm text-rose-800">
    <span>{error}</span><button type="button" className="catalogue-control" onClick={retry}>Retry</button>
  </div>;
  return loading ? <p role="status" className="px-4 py-3 text-sm text-[#745842]">Loading records…</p> : null;
}

function Pagination({ page, size, count, setPage, setSize, busy }: {
  page: number; size: number; count: number; setPage: (value: number) => void;
  setSize?: (value: number) => void; busy?: boolean;
}) {
  const pages = Math.max(1, Math.ceil(count / size));
  return <nav aria-label="Results pagination" className="catalogue-pagination flex flex-wrap items-center justify-between gap-3 border-t border-[#e8dbce] px-4 py-4 text-sm">
    <span aria-live="polite" className="font-semibold tabular-nums">{count ? `${Math.min((page - 1) * size + 1, count).toLocaleString()}–${Math.min(page * size, count).toLocaleString()} of ${count.toLocaleString()} records` : "0 records"}</span>
    <div className="flex flex-wrap items-center gap-2">
      {setSize && <label className="flex items-center gap-2">Rows per page
        <select className="catalogue-control" value={size} onChange={event => setSize(Number(event.target.value))}>
          {[25, 50, 100].map(value => <option key={value}>{value}</option>)}
        </select>
      </label>}
      <PageJump page={page} pages={pages} busy={busy} setPage={setPage} />
      <button type="button" className="catalogue-control" disabled={busy || page <= 1} onClick={() => setPage(1)}>First</button>
      <button type="button" className="catalogue-control" disabled={busy || page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
      <button type="button" className="catalogue-control" disabled={busy || page >= pages} onClick={() => setPage(page + 1)}>Next</button>
      <button type="button" className="catalogue-control" disabled={busy || page >= pages} onClick={() => setPage(pages)}>Last</button>
    </div>
  </nav>;
}

function PageJump({ page, pages, busy, setPage }: { page: number; pages: number; busy?: boolean; setPage: (value: number) => void }) {
  const [draft, setDraft] = useState(String(page));
  useEffect(() => setDraft(String(page)), [page]);
  const submit = () => {
    const target = Number(draft);
    if (Number.isInteger(target) && target >= 1 && target <= pages) setPage(target);
    else setDraft(String(page));
  };
  return <form className="flex items-center gap-2" onSubmit={event => { event.preventDefault(); submit(); }}>
    <label htmlFor="catalogue-page-number">Page</label>
    <input id="catalogue-page-number" type="number" min={1} max={pages} value={draft} disabled={busy || pages === 1}
      onChange={event => setDraft(event.target.value)} onBlur={submit} className="catalogue-control w-16 text-center tabular-nums" />
    <span className="whitespace-nowrap tabular-nums">of {pages.toLocaleString()}</span>
  </form>;
}

export function CatalogueEditor({ revision, run, setDrawer, setBulkDrawer, shelveCopy }: Props) {
  const [view, setView] = useState<CatalogueView>("catalog");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<CatalogueFilters>(emptyFilters);
  const [sort, setSort] = useState("title");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [covers, setCovers] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [notice, setNotice] = useState("");
  const [cartOpen, setCartOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(query.trim()); setPage(1); }, 280);
    return () => window.clearTimeout(timer);
  }, [query]);

  const loadSummary = useCallback((signal: AbortSignal) => {
    void revision;
    return readCatalogueSummary(signal);
  }, [revision]);
  const loadPage = useCallback((signal: AbortSignal) => {
    void revision;
    return readCataloguePage({ view, query: search, filters, sort, page, size, signal });
  }, [view, search, filters, sort, page, size, revision]);
  const summary = useResource(loadSummary);
  const result = useResource(loadPage);
  const pending = result.loading || search !== query.trim();
  const rows = result.data?.rows ?? [];
  const count = result.data?.count ?? 0;

  useEffect(() => {
    if (!pending && result.data) setPage(current => Math.min(current, Math.max(1, Math.ceil(count / size))));
  }, [pending, result.data, count, size]);

  function changeView(next: CatalogueView) {
    if (next === view) return;
    setView(next);
    setPage(1);
    if (next === "archived") setFilters(emptyFilters);
    if (next === "inventory") setFilters(current => ({ ...current, registered: "" }));
    setSelection(null);
  }

  function openDetails(row: CatalogueRow, trigger: HTMLButtonElement) {
    triggerRef.current = trigger;
    if (row.kind === "copy") setAction({ kind: "copy", row });
    else if (row.kind === "archived") return;
    else setSelection(row.kind === "group" ? { group: row.id, title: row.title }
      : { group: row.group_id, title: row.title, bookId: row.book_id });
  }

  async function executeRemoval(target: Removal) {
    const { error } = await database().schema("sora_v2").rpc("admin_remove_catalog_item", {
      p_action: target.action, p_book_id: target.bookId, p_copy_id: target.copyId ?? null,
    });
    if (error) throw new Error(error.message);
    setSelection(null);setAction(null);
    setNotice(`${target.title}: ${target.action === "restore" ? "restored" : target.action === "archive" ? "archived" : target.action === "withdraw_copy" ? "copy withdrawn" : "permanently deleted"}.`);
    void summary.retry();void result.retry();
  }

  function closeDetails() {
    setSelection(null);
    const trigger = triggerRef.current;
    requestAnimationFrame(() => trigger?.focus({ preventScroll: true }));
  }

  const stats = summary.data;
  const filterCount = Object.values(filters).filter(Boolean).length;
  const genreOptions = [...new Map((stats?.genres ?? []).flatMap(value => normalizeGenreLabels(value).map(label => [label, value] as const))).entries()].map(([label, value]) => [value, label] as [string, string]);
  return <div className="space-y-4">
    <BookArchiveManager run={run} />
    <InventoryAlerts />
    {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
    {cartOpen && <ReturnCart revision={revision} close={() => setCartOpen(false)} onShelve={shelveCopy} onBulkComplete={() => { void summary.retry(); void result.retry(); }} />}
    <section aria-label="Book management workspace" className="catalogue-workspace rounded-2xl border bg-[#fffdf9]">
      <div className="catalogue-summary">
        {stats && <dl className="flex flex-wrap gap-x-5 gap-y-2 text-xs">
          {([["Unique titles", stats.titles], ["Registered volumes", stats.volumes], ["Physical copies", stats.copies]] as const).map(([label, value]) =>
            <div key={label} className="flex items-baseline gap-1.5"><dt>{label}</dt><dd className="text-sm font-bold tabular-nums">{value.toLocaleString()}</dd></div>)}
        </dl>}
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" className="catalogue-control" onClick={() => { summary.retry(); result.retry(); }}>Refresh</button>
          <button type="button" className="catalogue-control" aria-expanded={cartOpen} onClick={() => setCartOpen(value => !value)}>
            <PackageOpen size={15} aria-hidden="true" /> Return Cart{stats ? ` (${stats.returns.toLocaleString()})` : ""}
          </button>
          <button type="button" className="catalogue-control" onClick={() => setBulkDrawer(true)}>Bulk Add</button>
          <button type="button" className="catalogue-control catalogue-primary" onClick={() => setDrawer(true)}><Plus size={15} aria-hidden="true" /> Add Book</button>
        </div>
      </div>
      <RequestFeedback loading={summary.loading && !stats} error={summary.error} retry={summary.retry} />
      <nav aria-label="Book Management views" className="flex flex-wrap gap-1 border-b border-[#e8dbce] px-3 pt-1">
        {(Object.keys(catalogueViews) as CatalogueView[]).map(key =>
          <button key={key} type="button" aria-pressed={view === key} onClick={() => changeView(key)} className="catalogue-tab">
            {catalogueViews[key]}
            {key === "attention" && stats && <span className="catalogue-attention-count">{(stats.unregistered + stats.damaged + stats.returns).toLocaleString()}</span>}
          </button>)}
      </nav>
      {view === "attention" && stats && <p className="border-b border-[#e8dbce] px-4 py-2 text-xs text-[#795339]">
        {stats.unregistered.toLocaleString()} volumes without copies · {stats.damaged.toLocaleString()} marked damaged · {stats.returns.toLocaleString()} in Return Cart
      </p>}
      <div className="catalogue-toolbar">
        <label className="catalogue-search">
          <Search size={16} aria-hidden="true" /><span className="sr-only">Search books and copies</span>
          <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Title, series, author, ISBN, or barcode" />
        </label>
        {view !== "archived" && <><FilterSelect label="Genre" value={filters.genre} items={genreOptions} onChange={value => updateFilter("genre", value)} />
        <FilterSelect label="Status" value={filters.status} items={inventoryStatuses.map(value => [value, statusLabel(value)])} onChange={value => updateFilter("status", value)} />
        <FilterSelect label="Condition" value={filters.condition} items={[["noted", "Has condition notes"], ["blank", "No condition notes"]]} onChange={value => updateFilter("condition", value)} />
        <FilterSelect label="Location" value={filters.shelf} items={[["unassigned", "Unassigned"], ...(stats?.shelves ?? []).map(value => [value, value] as const)]} onChange={value => updateFilter("shelf", value)} />
        {view !== "inventory" && <FilterSelect label="Registration" value={filters.registered} items={[["yes", "Has physical copies"], ["no", "No physical copies"]]} onChange={value => updateFilter("registered", value)} />}</>}
        {view !== "archived" && <label className="flex items-center gap-1.5 text-xs">Sort by
          <select className="catalogue-control" value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}><option value="title">Title</option><option value="author">Author</option></select>
        </label>}
        {view === "catalog" && <label className="flex min-h-10 items-center gap-2 rounded-lg border border-[#dac7b2] bg-white px-3 text-xs font-semibold"><input type="checkbox" checked={covers} onChange={event => setCovers(event.target.checked)} /> Show covers</label>}
        {(Boolean(query) || filterCount > 0) && <button type="button" className="catalogue-control" onClick={() => {
          setQuery(""); setSearch(""); setFilters(emptyFilters); setPage(1);
        }}>Clear all{filterCount ? ` (${filterCount})` : ""}</button>}
      </div>
      <RequestFeedback loading={pending} error={result.error} retry={result.retry} />
      <div className="catalogue-table-wrap" aria-busy={pending} tabIndex={0} role="region" aria-label={`${catalogueViews[view]} results`}>
        <table className="catalogue-table">
          <thead><tr>
            <th scope="col">{view === "catalog" ? "Title / author" : "Volume / author"}</th>
            {view === "catalog" ? <><th scope="col">Volumes</th><th scope="col">Copies</th><th scope="col">Inventory summary</th></> : view === "archived" ? <><th scope="col">Volume</th><th scope="col">Copies</th><th scope="col">ISBN</th></>
              : <><th scope="col">Copy barcode</th><th scope="col">{view === "attention" ? "Needs attention" : "Status"}</th><th scope="col">Condition notes</th><th scope="col">Location</th></>}
            <th scope="col"><span className="sr-only">Details</span></th>
          </tr></thead>
          <tbody>
            {rows.filter(row => view === "catalog" ? row.kind === "group" : row.kind !== "group").map(row =>
              <RecordRow key={`${row.kind}-${row.id}`} row={row} covers={covers} selected={row.kind === "group" ? row.id === selection?.group : row.kind === "unregistered" && row.book_id === selection?.bookId} pending={pending} onOpen={openDetails} onRemove={setRemoval} />)}
          </tbody>
        </table>
      </div>
      {!pending && !result.error && !rows.length && <p className="px-4 py-8 text-center text-sm text-[#745842]">No records match this view and its filters.</p>}
      <Pagination page={page} size={size} count={count} setPage={setPage} busy={pending} setSize={value => { setSize(value); setPage(1); }} />
    </section>
    {selection && !action && <DetailsDrawer key={selection.bookId ?? selection.group} selection={selection} revision={revision} close={closeDetails} onAction={setAction} onRemove={setRemoval} run={run} />}
    {action?.kind === "edit" && <EditBookCover book={action.book} close={closeAction} run={run} />}
    {action?.kind === "register" && <RegisterCopy book={action.book} close={closeAction} run={run} />}
    {action?.kind === "bulk" && <BulkCopies book={action.book} close={closeAction} run={run} />}
    {action?.kind === "copy" && <EditOneCopy key={action.row.copy_id} copy={projectCopy(action.row)} title={action.row.title} close={closeAction} run={run} />}
    {removal && <ConfirmRemoval title={removal.action === "archive" ? "Archive this volume from the active catalog?" : removal.action === "restore" ? "Restore this archived volume?" : removal.action === "withdraw_copy" ? "Withdraw this physical copy?" : "Permanently delete this unused record?"} description={removal.action === "archive" ? "This volume will be hidden from readers and BON. Existing reading history is preserved." : removal.action === "restore" ? "This volume will return to the active catalog." : removal.action === "withdraw_copy" ? "The copy will no longer be available for reading. Its history and barcode remain on record." : "This action cannot be undone. The server will refuse deletion if any copies or historical activity depend on this record."} name={removal.title} author={removal.author} cover={removal.cover} detail={removal.detail + (removal.copies !== undefined ? ` · ${removal.copies} physical copies` : "")} confirmLabel={removal.action === "archive" ? "Archive volume" : removal.action === "restore" ? "Restore volume" : removal.action === "withdraw_copy" ? "Withdraw copy" : "Permanently delete"} onConfirm={()=>executeRemoval(removal)} onClose={()=>setRemoval(null)} />}
  </div>;

  function updateFilter(key: keyof CatalogueFilters, value: string) {
    setFilters(current => ({ ...current, [key]: value }));
    setPage(1);
  }

  function closeAction() {
    setAction(null);
    if (!selection) triggerRef.current?.focus({ preventScroll: true });
  }
}

function FilterSelect({ label, value, items, onChange }: {
  label: string; value: string; items: ReadonlyArray<readonly [string, string]>; onChange: (value: string) => void;
}) {
  return <select className="catalogue-control" aria-label={label} data-active={Boolean(value)} value={value} onChange={event => onChange(event.target.value)}>
    <option value="">{label}: All</option>
    {value && !items.some(([key]) => key === value) && <option value={value}>{label}: {value}</option>}
    {items.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
  </select>;
}

function RecordRow({ row, covers, selected, pending, onOpen, onRemove }: {
  row: CatalogueRow; covers: boolean; selected: boolean; pending: boolean;
  onOpen: (row: CatalogueRow, trigger: HTMLButtonElement) => void;
  onRemove: (target: Removal) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [menuAbove, setMenuAbove] = useState(false);
  return <tr data-selected={selected} className="cursor-pointer" onClick={event => {
    if (!pending && event.target instanceof Element && !event.target.closest("button")) button.current?.click();
  }}>
    <th scope="row">
      <button ref={button} type="button" className="catalogue-title-button" disabled={pending || row.kind === "archived" || (row.kind === "copy" && row.copy_status === "Withdrawn")} aria-haspopup="dialog"
        aria-expanded={row.kind === "copy" ? undefined : selected}
        onClick={event => onOpen(row, event.currentTarget)}>
        {row.kind === "group" && covers && (row.cover ? <CoverThumbnail url={row.cover} /> : <span className="catalogue-thumb"><BookOpen size={14} aria-hidden="true" /></span>)}
        <span className="min-w-0"><strong className="block truncate" title={row.title}>{row.title}</strong>
          <small className="block truncate text-[#735843]">{row.author || "Unknown author"}{row.kind === "copy" && row.volume !== null ? ` · Vol. ${row.volume}` : ""}</small></span>
      </button>
    </th>
    {row.kind === "group" ? <>
      <td className="tabular-nums">{row.volumes.toLocaleString()}</td><td className="tabular-nums">{row.copies.toLocaleString()}</td>
      <td>{row.copies ? <span className="flex flex-wrap gap-x-3 gap-y-1">{Object.entries(row.statuses).map(([status, total]) =>
        <span key={status} className={status === "Damaged" || status === "In Return Cart" ? "font-semibold text-[#943916]" : ""}>{total.toLocaleString()} {statusLabel(status)}</span>)}</span> : "No copies"}</td>
    </> : row.kind === "archived" ? <>
      <td>{row.volume_number ?? "—"}</td><td>{row.copies.toLocaleString()}</td><td className="font-mono">{row.isbn || "—"}</td>
    </> : row.kind === "copy" ? <>
      <td className="font-mono">{row.barcode}</td>
      <td><CopyStatus status={row.copy_status} /></td>
      <td><span className="block max-w-48 truncate" title={row.condition_notes ?? undefined}>{row.condition_notes || "—"}</span></td>
      <td>{row.shelf_location || "Unassigned"}</td>
    </> : <><td>—</td><td className="font-semibold text-[#943916]">No physical copies</td><td>—</td><td>—</td></>}
    <td><details className="relative" onKeyDown={event=>{if(event.key==="Escape"){event.preventDefault();event.currentTarget.open=false;event.currentTarget.querySelector("summary")?.focus();}}} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))event.currentTarget.open=false;}}><summary tabIndex={0} onClick={event=>{const rect=event.currentTarget.getBoundingClientRect();const bounds=event.currentTarget.closest(".catalogue-table-wrap")?.getBoundingClientRect();setMenuAbove(Boolean(bounds&&bounds.bottom-rect.bottom<210&&rect.top-bounds.top>210));}} aria-label={`Actions for ${row.title}`} className="grid h-10 w-10 cursor-pointer list-none place-items-center rounded-lg border border-[#ddc8af] bg-white text-[#825333] [&::-webkit-details-marker]:hidden"><MoreHorizontal size={19} /></summary><div className={`absolute right-0 z-30 min-w-44 rounded-xl border border-[#dcc6a8] bg-[#fffaf1] p-1.5 text-xs shadow-xl ${menuAbove?"bottom-full":"top-full"}`}>
      {row.kind === "archived" ? <>
        <button type="button" className="block w-full rounded-lg px-3 py-2.5 text-left hover:bg-[#f5e7d2]" onClick={()=>onRemove({action:"restore",bookId:row.book_id,title:row.title,author:row.author,cover:row.coverimage_url,detail:row.volume_number!==null?`Volume ${row.volume_number}`:"Archived edition",copies:row.copies})}>Restore volume</button>
        <button type="button" disabled={row.copies>0} title={row.copies>0?"Restore the volume and remove its physical copies first":undefined} className="block w-full rounded-lg px-3 py-2.5 text-left text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40" onClick={()=>onRemove({action:"delete_book",bookId:row.book_id,title:row.title,author:row.author,cover:row.coverimage_url,detail:"Archived catalog record",copies:row.copies})}>Permanently delete</button>
      </> : row.kind === "copy" ? <>
        {row.copy_status!=="Withdrawn" && <button type="button" className="block w-full rounded-lg px-3 py-2.5 text-left hover:bg-[#f5e7d2]" onClick={()=>button.current?.click()}>Manage physical copy</button>}
        <button type="button" className="block w-full rounded-lg px-3 py-2.5 text-left text-rose-700 hover:bg-rose-50" onClick={()=>onRemove({action:row.copy_status==="Withdrawn"?"delete_copy":"withdraw_copy",bookId:row.book_id,copyId:row.copy_id,title:row.title,author:row.author,detail:`Barcode ${row.barcode}`})}>{row.copy_status==="Withdrawn"?"Permanently delete unused copy":"Withdraw copy"}</button>
      </> : <>
        <button type="button" className="block w-full rounded-lg px-3 py-2.5 text-left hover:bg-[#f5e7d2]" onClick={()=>button.current?.click()}>View book details</button>
        <button type="button" className="block w-full rounded-lg px-3 py-2.5 text-left hover:bg-[#f5e7d2]" onClick={()=>button.current?.click()}>Edit metadata · choose volume</button>
        <button type="button" className="block w-full rounded-lg px-3 py-2.5 text-left hover:bg-[#f5e7d2]" onClick={()=>button.current?.click()}>Manage copies · choose volume</button>
        <button type="button" className="block w-full rounded-lg px-3 py-2.5 text-left text-rose-700 hover:bg-rose-50" onClick={()=>button.current?.click()}>Archive · choose volume</button>
      </>}
    </div></details></td>
  </tr>;
}

function CopyStatus({ status }: { status: string }) {
  const label = statusLabel(status);
  return <span className={`inline-flex rounded-full border px-2.5 py-0.5 font-semibold ${statusStyle(label)}`}>{label}</span>;
}

function CoverThumbnail({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="catalogue-thumb"><BookOpen size={14} aria-hidden="true" /></span>;
  const sized = url.includes('/storage/v1/object/public/')
    ? url.replace('/storage/v1/object/public/', '/storage/v1/render/image/public/') + (url.includes('?') ? '&' : '?') + 'width=80&height=112&resize=contain&quality=65'
    : url;
  return <img src={sized} alt="" loading="lazy" decoding="async" width={40} height={56} onError={() => setFailed(true)} className="catalogue-thumb" />;
}

function DetailsDrawer({ selection, revision, close, onAction, onRemove, run }: {
  selection: Selection; revision: number; close: () => void; onAction: (action: Action) => void; onRemove: (target: Removal) => void; run: Run;
}) {
  const [page, setPage] = useState(1);
  const [currentVolume, setCurrentVolume] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkOpen, setBulkOpen] = useState(false);
  const load = useCallback((signal: AbortSignal) => {
    void revision;
    return readCatalogueVolumes(selection.group, page, signal, selection.bookId);
  }, [selection.group, selection.bookId, page, revision]);
  const result = useResource(load);
  const rows = result.data?.rows ?? [];
  const pageIds = rows.map(volume => volume.book.book_id);
  const allPageSelected = pageIds.length > 0 && pageIds.every(id => selectedIds.includes(id));
  const toggleVolume = (id: number) => setSelectedIds(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  return <CatalogueDialog title={selection.title} close={close}>
    <RequestFeedback {...result} />
    {!selection.bookId && rows.length > 0 && <div className="sticky top-0 z-10 border-b border-[#d9bb8e] bg-[linear-gradient(110deg,#fff8e9,#f8e3c5)] px-4 py-3 shadow-[0_5px_16px_rgba(91,50,21,.08)]">
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#913b18] text-white shadow-sm"><Layers3 size={17} /></span>
        <div className="mr-auto min-w-[140px]"><strong className="block text-xs text-[#51311e]">Choose volumes to update</strong><span aria-live="polite" className="text-[11px] text-[#89684e]">{selectedIds.length ? `${selectedIds.length} selected` : "Select one or more volumes"}</span></div>
        <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-[#d6b888] bg-white/80 px-3 text-xs font-bold text-[#64432d] transition hover:bg-white"><input type="checkbox" checked={allPageSelected} onChange={() => setSelectedIds(current => allPageSelected ? current.filter(id => !pageIds.includes(id)) : [...new Set([...current, ...pageIds])])} className="h-4 w-4 accent-[#913b18]" /> Select page</label>
        {selectedIds.length > 0 && <button type="button" className="min-h-10 rounded-xl px-3 text-xs font-bold text-[#8f3c18] hover:bg-white/60" onClick={() => setSelectedIds([])}>Clear</button>}
        <button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#913b18] px-4 text-xs font-bold text-white shadow-sm transition hover:bg-[#772f13] disabled:cursor-not-allowed disabled:bg-[#c7a898]" disabled={!selectedIds.length || selectedIds.length > 100} onClick={() => setBulkOpen(true)}><PencilLine size={14} /> Bulk edit</button>
      </div>
      {selectedIds.length > 100 && <p className="mt-2 text-[11px] font-semibold text-rose-700">Choose at most 100 volumes for one update.</p>}
    </div>}
    {!result.loading && !result.error && !rows.length && <p className="p-4 text-sm">This title is no longer in the catalog.</p>}
    {rows.map(volume => <VolumeRow key={volume.book.book_id} volume={volume}
      open={currentVolume === volume.book.book_id || result.data?.count === 1}
      onToggle={() => setCurrentVolume(current => current === volume.book.book_id ? null : volume.book.book_id)}
      single={result.data?.count === 1} onAction={onAction} onRemove={onRemove} revision={revision}
      selected={selectedIds.includes(volume.book.book_id)} onSelect={() => toggleVolume(volume.book.book_id)} selectable={!selection.bookId} />)}
    {(result.data?.count ?? 0) > 25 && <Pagination page={page} size={25} count={result.data!.count} setPage={setPage} busy={result.loading} />}
    {bulkOpen && <BulkEditVolumes ids={selectedIds} title={selection.title} run={run} close={() => setBulkOpen(false)} done={() => { setSelectedIds([]); void result.retry(); }} />}
  </CatalogueDialog>;
}

function CatalogueDialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  function dismiss() {
    ref.current?.close();
    close();
  }
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const compact = window.matchMedia("(max-width: 767px)");
    const position = () => {
      const previousFocus = document.activeElement;
      if (dialog.open) dialog.close();
      if (compact.matches) dialog.showModal();
      else dialog.show();
      if (previousFocus instanceof HTMLElement && dialog.contains(previousFocus)) previousFocus.focus({ preventScroll: true });
      else dialog.querySelector("button")?.focus({ preventScroll: true });
    };
    position();
    compact.addEventListener("change", position);
    return () => { compact.removeEventListener("change", position); dialog.close(); };
  }, []);
  return createPortal(<dialog ref={ref} className="catalogue-detail" aria-labelledby="catalogue-detail-title"
    onCancel={event => { event.preventDefault(); dismiss(); }}
    onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); dismiss(); } }}>
    <header className="flex items-start justify-between gap-3 border-b border-[#e8dbce] bg-[#fcf6ed] px-4 py-3">
      <h2 id="catalogue-detail-title" className="min-w-0 break-words font-serif text-xl font-semibold">{title}</h2>
      <button type="button" aria-label="Close title details" onClick={dismiss} className="catalogue-control"><X size={17} /></button>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
  </dialog>, document.body);
}

function VolumeRow({ volume, open, onToggle, single, onAction, onRemove, revision, selected, onSelect, selectable }: {
  volume: VolumeDetail; open: boolean; onToggle: () => void;
  single: boolean; onAction: (action: Action) => void; onRemove: (target: Removal) => void; revision: number;
  selected: boolean; onSelect: () => void; selectable: boolean;
}) {
  const { book, copies, reads, number } = volume;
  const detailsId = `catalogue-volume-${book.book_id}`;
  const fields = [
    ["ISBN", book.isbn], ["Series", book.series_name], ["Original title", book.original_title], ["Romanized title", book.romanized_title],
    ["Genre", book.book_genres.map(item => item.genre).join(", ")], ["Publisher", book.publisher],
    ["Publication date", book.publication_date], ["Imprint", book.imprint], ["Type", book.book_type],
    ["Age rating", ageRatingLabel(book.age_rating)], ["Demographic", book.demographic], ["Themes", book.themes],
    ["Contributors", volume.contributors], ["Format", volume.format],
  ] as const;
  return <article className={`border-b border-[#e8dbce] p-4 transition ${selected ? "bg-[#fff8e9] shadow-[inset_3px_0_0_#a94c1d]" : "bg-transparent"}`}>
    {selectable && <label className={`mb-2 inline-flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${selected ? "bg-[#943b16] text-white" : "border border-[#dfc9ab] bg-white text-[#745139] hover:bg-[#fff8e9]"}`}><input type="checkbox" checked={selected} onChange={onSelect} className={`h-3.5 w-3.5 ${selected ? "accent-white" : "accent-[#913b18]"}`} /> {selected ? "Selected" : "Select"} {number !== null ? `volume ${number}` : "volume"}</label>}
    {single ? <h3 className="text-sm font-semibold">{book.title}</h3> :
      <button type="button" aria-expanded={open} aria-controls={detailsId} onClick={onToggle} className="flex w-full items-start justify-between gap-2 text-left text-sm font-semibold">
        <span>{number !== null ? `Vol. ${number} · ` : ""}{book.title}</span><ChevronRight size={16} className={`shrink-0 ${open ? "rotate-90" : ""}`} aria-hidden="true" />
      </button>}
    <p className="mt-1 text-xs text-[#735843]">{book.author || "Unknown author"} · {copies.toLocaleString()} copies · {reads.toLocaleString()} reads</p>
    <div id={detailsId} hidden={!open}>
      {open && <>
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 break-words text-xs">
          {fields.filter(([, value]) => value !== null && value !== "").map(([label, value]) => <div key={label}><dt className="font-semibold">{label}</dt><dd>{value}</dd></div>)}
        </dl>
        {book.description && <p className="mt-3 break-words text-xs leading-5">{book.description}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="catalogue-control" onClick={() => onAction({ kind: "edit", book })}>Edit volume</button>
          <button type="button" className="catalogue-control catalogue-primary" onClick={() => onAction({ kind: "register", book })}>Register copy</button>
          {copies > 0 && <button type="button" className="catalogue-control" onClick={() => onAction({ kind: "bulk", book })}>Manage copies</button>}
          <button type="button" className="catalogue-control text-rose-700" onClick={() => onRemove({action:"archive",bookId:book.book_id,title:book.title,author:book.author||"",cover:book.cover_image_url,detail:number!==null?`Volume ${number}`:"Catalog edition",copies})}>Archive volume</button>
        </div>
        {copies > 0 && <CopyDetails book={book} onAction={onAction} onRemove={onRemove} revision={revision} />}
      </>}
    </div>
  </article>;
}

function CopyDetails({ book, onAction, onRemove, revision }: { book: Book; onAction: (action: Action) => void; onRemove: (target: Removal) => void; revision: number }) {
  const [open, setOpen] = useState(false);
  return <div className="mt-3">
    <button type="button" className="catalogue-control" aria-expanded={open} onClick={() => setOpen(value => !value)}>{open ? "Hide physical copies" : "View physical copies"}</button>
    {open && <VolumeCopies book={book} onAction={onAction} onRemove={onRemove} revision={revision} />}
  </div>;
}

function VolumeCopies({ book, onAction, onRemove, revision }: { book: Book; onAction: (action: Action) => void; onRemove: (target: Removal) => void; revision: number }) {
  const [page, setPage] = useState(1);
  const load = useCallback((signal: AbortSignal) => {
    void revision;
    return readCataloguePage({ view: "inventory", page, size: 25, bookId: book.book_id, signal });
  }, [book.book_id, page, revision]);
  const result = useResource(load);
  return <div className="mt-2 border-y border-[#e8dbce]">
    <RequestFeedback {...result} />
    {result.data?.rows.map(row => row.kind === "copy" && <div key={row.copy_id} className="border-b border-[#f0e6da] py-2 text-xs">
      <div className="flex flex-wrap items-center gap-1.5"><strong className="break-all font-mono">{row.barcode}</strong><CopyStatus status={row.copy_status} /></div>
      <p className="mt-1 break-words">{row.shelf_location ?? "Unassigned"} · {row.condition_notes || "No condition notes"}</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {row.copy_status!=="Withdrawn" && <button type="button" className="catalogue-control" onClick={() => onAction({ kind: "copy", row })}>Edit copy</button>}
        <button type="button" className="catalogue-control" onClick={() => printBookLabels([copyLabel(book, projectCopy(row))])}>Print label</button>
        <button type="button" className="catalogue-control text-rose-700" onClick={()=>onRemove({action:row.copy_status==="Withdrawn"?"delete_copy":"withdraw_copy",bookId:book.book_id,copyId:row.copy_id,title:book.title,author:book.author||"",cover:book.cover_image_url,detail:`Barcode ${row.barcode}`})}>{row.copy_status==="Withdrawn"?"Delete unused copy":"Withdraw copy"}</button>
      </div>
    </div>)}
    <Pagination page={page} size={25} count={result.data?.count ?? 0} setPage={setPage} busy={result.loading} />
  </div>;
}

const copyLabel = (book: Book, copy: Copy) => ({
  book_id: book.book_id, copy_id: copy.copy_id, copy_number: copy.copy_number, barcode: copy.identifier_value, title: book.title,
});

function BulkCopies({ book, close, run }: { book: Book; close: () => void; run: Run }) {
  const load = useCallback((signal: AbortSignal) => readVolumeCopies(book.book_id, signal), [book.book_id]);
  const result = useResource(load);
  const copies = result.data;
  if (copies) return <EditCopyLocation book={book} copies={copies} close={close} run={run}
    onPrint={() => printBookLabels(copies.map(copy => copyLabel(book, copy)))} />;
  return <CatalogueDialog title="Manage copies" close={close}><RequestFeedback {...result} /></CatalogueDialog>;
}

function ReturnCart({ revision, close, onShelve, onBulkComplete }: { revision: number; close: () => void; onShelve: Props["shelveCopy"]; onBulkComplete: () => void }) {
  const load = useCallback((signal: AbortSignal) => {
    void revision;
    return readReturnCart(signal);
  }, [revision]);
  const result = useResource(load);
  if (result.data) return <ReturnCartStation {...result.data} close={close} onShelve={onShelve} refresh={result.retry} onBulkComplete={onBulkComplete} loading={result.loading} loadError={result.error} />;
  return <section aria-labelledby="return-cart-loading-title" className="mb-4 overflow-hidden rounded-2xl border border-[#d9c5aa] bg-[#fffdf9] shadow-sm"><header className="flex items-center justify-between border-b border-[#eadfd3] bg-[#fcf7ef] p-4"><h2 id="return-cart-loading-title" className="font-serif text-xl font-semibold">Return Cart</h2><button type="button" onClick={close} className="min-h-9 rounded-lg border border-[#d8c3ad] bg-white px-3 text-xs font-bold">Close</button></header><RequestFeedback {...result} /></section>;
}
