"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { database } from "../../lib/supabase";
import type { Book, Copy } from "./dashboard-data";

export const copyStatusOptions = [["In-Shelf", "In Shelf"], ["On Hold", "On Hold (Reserved)"], ["In Return Cart", "Return Cart"], ["Damaged", "Damaged"]] as const;
const field = "mt-1.5 min-h-11 w-full rounded-lg border border-[#d9c8b7] bg-white px-3 text-sm outline-none focus:border-[#c4800c] focus:ring-2 focus:ring-[#f3d793]/50";

export function EditOneCopy({ copy, title, close, run }: {
  copy: Copy; title: string; close: () => void;
  run: (action: () => PromiseLike<{ error: unknown }>, success: string) => Promise<boolean>;
}) {
  const [shelf, setShelf] = useState(copy.shelf_location ?? "");
  const original = ({ IN_SHELF: "In-Shelf", WITH_READER: "With Reader", RETURN_CART: "In Return Cart" })[copy.status] ?? copy.status;
  const [status, setStatus] = useState(original);
  const [notes, setNotes] = useState(copy.condition_notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(<dialog ref={dialog} aria-labelledby="single-copy-title" className="catalogue-copy-edit m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-[#d9c8b7] bg-[#fffdf9] p-5 text-[#4a321f] backdrop:bg-black/50"
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <form onSubmit={async event => {
      event.preventDefault();
      if (busy || !shelf) return;
      setBusy(true);
      setError("");
      try {
        const ok = await run(() => database().schema("sora_v2").rpc("admin_update_copy_location", {
          p_copy_id: copy.copy_id, p_shelf_location: shelf, p_status: status,
          p_condition_notes: notes.trim() || null,
        }), "Physical copy updated");
        if (ok) close();
        else setError("The copy was not saved. Check its current shelf and status before trying again.");
      } finally {
        setBusy(false);
      }
    }}>
      <h2 id="single-copy-title" className="font-serif text-xl font-semibold">Edit physical copy</h2>
      <p className="mt-1 break-words text-sm">{title} · {copy.identifier_value}</p>
      {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}
      <div className="mt-4 space-y-3">
        <ShelfField value={shelf} setValue={setShelf} />
        <label className="block text-xs font-bold">Inventory status
          <select value={status} onChange={event => setStatus(event.target.value)} className={field}>
            {original === "With Reader" && <option>With Reader</option>}
            {copyStatusOptions.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="block text-xs font-bold">Condition notes
          <textarea rows={3} value={notes} onChange={event => setNotes(event.target.value)} className={`${field} py-2`} />
        </label>
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={close} disabled={busy} className="catalogue-control">Cancel</button>
        <button type="submit" disabled={!shelf || busy} className="catalogue-control catalogue-primary">{busy ? "Saving…" : "Save copy"}</button>
      </div>
    </form>
  </dialog>, document.body);
}

export function RegisterCopy({ book, close, run }: { book: Book; close: () => void; run: (action: () => PromiseLike<{ error: unknown }>, success: string) => Promise<boolean> }) {
  const [shelf, setShelf] = useState(""); const [notes, setNotes] = useState(""); const [barcode, setBarcode] = useState(""); const [busy, setBusy] = useState(false);
  return createPortal(<div className="fixed inset-0 z-[100] grid place-items-center overflow-hidden bg-[#2d190c]/45 p-3 backdrop-blur-sm"><form role="dialog" aria-modal="true" aria-labelledby="copy-location-title" className="max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#B59A6A] bg-[#FAF6EE] p-5 text-[#4A321F] shadow-2xl sm:p-7" onSubmit={async event => { event.preventDefault(); if (busy || !barcode.trim()) return; setBusy(true); try { const ok = await run(() => database().schema("sora_v2").rpc("admin_add_located_copy", { p_book_id: book.book_id, p_shelf_location: shelf, p_barcode: barcode.trim(), p_condition_notes: notes.trim() || null }), "Physical copy added to the catalogue"); if (ok) close(); } finally { setBusy(false); } }}>
    <div className="flex items-start justify-between gap-4"><div><p className="text-[9px] font-bold uppercase tracking-[.18em] text-[#a83d12]">New physical copy</p><h2 id="copy-location-title" className="mt-2 font-serif text-2xl">Register inventory</h2><p className="mt-1 text-sm text-[#80654f]">{book.title}</p></div><button type="button" onClick={close} aria-label="Close" className="grid h-10 w-10 place-items-center rounded-full border bg-white"><X size={18} /></button></div>
    <div className="mt-6 space-y-4"><label className="block text-xs font-bold">Physical-copy barcode<input required maxLength={50} value={barcode} onChange={event => setBarcode(event.target.value)} className={field} placeholder="Scan or enter the unique barcode" /></label><ShelfField value={shelf} setValue={setShelf} /><label className="block text-xs font-bold">Condition notes<textarea value={notes} onChange={event => setNotes(event.target.value)} className={`${field} min-h-24 py-3`} /></label></div>
    <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" disabled={busy} onClick={close} className="min-h-11 rounded-lg border border-[#B59A6A] px-4 text-sm">Cancel</button><button disabled={busy} className="min-h-11 rounded-lg bg-[#4A321F] px-5 text-sm font-bold text-[#FAF6EE]">{busy ? "Saving…" : "Register physical copy"}</button></div>
  </form></div>, document.body);
}

function ShelfField({ value, setValue }: { value: string; setValue: (value: string) => void }) { return <label className="block text-xs font-bold">Destination shelf<select required value={value} onChange={event => setValue(event.target.value)} className={field}><option value="">Select a shelf</option>{[1,2,3,4,5].map(number => <option key={number} value={`Shelf A${number}`}>Main Reading Hall · Shelf A{number}</option>)}</select></label>; }
