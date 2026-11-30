"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BookOpen, RotateCcw, X } from "lucide-react";

export function ConfirmRemoval({ title, description, name, author, cover, detail, confirmLabel, onConfirm, onClose, intent = "remove" }: {
  title: string; description: string; name?: string; author?: string; cover?: string | null;
  detail?: string; confirmLabel: string; onConfirm: () => Promise<void> | void; onClose: () => void;
  intent?: "remove" | "restore";
}) {
  const titleId = useId();
  const descriptionId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  const confirm = async () => {
    if (busy) return;
    setBusy(true); setError("");
    try { await onConfirm(); onClose(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The action could not be completed."); setBusy(false); }
  };
  return createPortal(<dialog ref={ref} onCancel={event => { if (busy) event.preventDefault(); else onClose(); }}
    aria-labelledby={titleId} aria-describedby={descriptionId} className="max-h-[calc(100dvh-2rem)] w-[min(94vw,520px)] overflow-y-auto rounded-2xl border border-[#ddb57a] bg-[#fffaf1] p-0 text-[#51321e] shadow-2xl backdrop:bg-[#301b12]/60">
    <div className="p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3"><div className="grid h-11 w-11 place-items-center rounded-xl border border-[#e2c69d] bg-[#f5e8d4] text-[#88542e]">{intent === "restore" ? <RotateCcw size={21} /> : <BookOpen size={21} />}</div>
        <button type="button" disabled={busy} onClick={onClose} aria-label="Close confirmation" className="grid h-11 w-11 place-items-center rounded-lg hover:bg-[#f5ead9] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a83d12]"><X size={18} /></button></div>
      <h2 id={titleId} className="mt-3 font-serif text-2xl font-semibold">{title}</h2>
      <p id={descriptionId} className="mt-2 text-sm leading-6 text-[#775843]">{description}</p>
      {(name || detail) && <div className="mt-4 flex items-center gap-3 rounded-xl bg-[#f5e8d4] p-3">
        <span className="grid h-14 w-10 shrink-0 place-items-center overflow-hidden rounded-md bg-[#e6d1b1] text-[#986b3d]">{cover ? <img src={cover} alt="" className="h-full w-full object-cover" /> : <BookOpen size={17} />}</span>
        <div className="min-w-0"><strong className="block break-words text-sm">{name || detail}</strong>{author && <span className="block text-xs text-[#85694f]">{author}</span>}{detail && name && <span className="block text-xs text-[#85694f]">{detail}</span>}</div>
      </div>}
      {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-[#e8d6ba] pt-4">
        <button type="button" autoFocus disabled={busy} onClick={onClose} className="min-h-11 rounded-xl border border-[#d7c4aa] bg-white px-4 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a83d12]">Cancel</button>
        <button type="button" disabled={busy} onClick={() => void confirm()} className={`min-h-11 rounded-xl px-4 text-sm font-bold text-white disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a83d12] ${intent === "restore" ? "bg-[#a83d12] hover:bg-[#89310e]" : "bg-[#b93832]"}`}>{busy ? "Working…" : confirmLabel}</button>
      </div>
    </div>
  </dialog>, document.body);
}
