"use client";
import { useEffect, useState } from "react";
import { database } from "../../lib/supabase";
import { BulkEditVolumes } from "./BulkEditVolumes";

type Row = { book_id: number; title: string; isbn: string | null; archived_at: string | null };
type Run = (action: () => PromiseLike<{ error: unknown }>, success: string) => Promise<boolean>;
export function BookArchiveManager({ run }: { run: Run }) {
  const [open, setOpen] = useState(false);
  const [archived, setArchived] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<number[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setBusy(true); setError(""); setSelected([]);
    void (async () => {
      const all: Row[] = [];
      for (let offset = 0; ; offset += 500) {
        let request = database().schema("sora_v2").from("books").select("book_id,title,isbn,archived_at").order("book_id").range(offset, offset + 499);
        request = archived ? request.not("archived_at", "is", null) : request.is("archived_at", null);
        const { data, error: failure } = await request;
        if (cancelled) return;
        if (failure) { setError("Archive tools require migration 043. " + failure.message); setBusy(false); return; }
        all.push(...data as Row[]);
        if (data.length < 500) break;
      }
      if (!cancelled) { setRows(all); setBusy(false); }
    })();
    return () => { cancelled = true; };
  }, [open, archived, revision]);
  const visible = rows.filter(row => `${row.title} ${row.isbn ?? ""}`.toLowerCase().includes(query.toLowerCase()));
  async function apply() {
    if (!confirm || busy) return;
    setBusy(true);
    const ok = await run(() => database().schema("sora_v2").rpc("admin_set_book_archived", { p_book_ids: confirm, p_archived: !archived }), `${confirm.length} books ${archived ? "restored" : "archived"}`);
    setBusy(false); setConfirm(null);
    if (ok) setRevision(value => value + 1);
  }
  return <section className="rounded-2xl border border-[#dfc69f] bg-[#fffaf1] p-4 text-[#54341f]">
    <button type="button" className="catalogue-control" aria-expanded={open} onClick={() => setOpen(!open)}>Archive and restore books</button>
    {open && <div className="mt-3 space-y-3">
      <div className="flex flex-wrap gap-2">{[false, true].map(value => <button key={String(value)} className="catalogue-control" aria-pressed={archived === value} onClick={() => { setArchived(value); setConfirm(null); }}>{value ? "Archived books" : "Active books"}</button>)}</div>
      <input aria-label="Search archive records" className="catalogue-control w-full" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search title or ISBN" />
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Loading books…</p>}
      <div className="flex flex-wrap gap-2"><button className="catalogue-control" disabled={busy} onClick={() => setSelected(visible.map(row => row.book_id))}>Select all matching ({visible.length})</button><button className="catalogue-control" onClick={() => setSelected([])}>Deselect all</button><button className="catalogue-control" disabled={busy || !selected.length} onClick={() => setConfirm(selected)}>{archived ? "Restore" : "Archive"} selected ({selected.length})</button><button className="catalogue-control" disabled={busy || !selected.length || selected.length > 100} onClick={() => setEditing(true)}>Bulk edit selected</button></div>
      <div className="max-h-80 overflow-y-auto">{visible.map(row => <div key={row.book_id} className="flex flex-wrap items-center gap-3 border-b border-[#dfc69f] py-3"><label className="flex min-w-0 flex-1 items-center gap-3"><input type="checkbox" checked={selected.includes(row.book_id)} onChange={() => setSelected(ids => ids.includes(row.book_id) ? ids.filter(id => id !== row.book_id) : [...ids, row.book_id])} /><span className="break-words">{row.title}<small className="block">{row.isbn}</small></span></label><button className="catalogue-control" disabled={busy} onClick={() => setConfirm([row.book_id])}>{archived ? "Restore" : "Archive"}</button></div>)}</div>
      {!busy && !visible.length && <p>No matching books.</p>}
      {confirm && <div role="alertdialog" aria-label="Confirm catalog changes" className="rounded-xl border border-[#b86a34] bg-[#f8ead8] p-4"><p>{archived ? "Restore" : "Archive"} {confirm.length} books? Copies and reading history are retained. Books held by readers must be returned first.</p><div className="mt-3 flex gap-3"><button className="catalogue-control" disabled={busy} onClick={() => void apply()}>Confirm {archived ? "restore" : "archive"}</button><button className="catalogue-control" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button></div></div>}
      {editing && <BulkEditVolumes ids={selected} title="Selected catalog books" run={run} close={() => setEditing(false)} done={() => setRevision(value => value + 1)} />}
    </div>}
  </section>;
}
