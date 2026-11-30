"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { BookOpenCheck, Check, Layers3, LoaderCircle, Sparkles, X } from "lucide-react";
import { database } from "../../lib/supabase";
import { AgeRatingSelect } from "./AgeRatingSelect";

type Field = "series_name" | "age_rating" | "book_description" | "book_genre" | "demographic" | "themes" | "publisher" | "imprint" | "book_type";
const fields: { key: Field; label: string; hint: string; placeholder: string; wide?: boolean }[] = [
  { key: "series_name", label: "Series name", hint: "Shared series; individual volume numbers stay unchanged", placeholder: "Enter verified series name" },
  { key: "age_rating", label: "Age rating", hint: "Everyone, Teen, or Older Teen", placeholder: "Choose age rating" },
  { key: "book_type", label: "Book type", hint: "Catalogue format", placeholder: "Choose a type" },
  { key: "book_genre", label: "Genre", hint: "Primary catalogue genre", placeholder: "e.g. Action" },
  { key: "demographic", label: "Demographic", hint: "Intended reader group", placeholder: "e.g. Shonen" },
  { key: "publisher", label: "Publisher", hint: "Publishing company", placeholder: "Enter publisher" },
  { key: "imprint", label: "Imprint", hint: "Publisher imprint", placeholder: "Enter imprint" },
  { key: "themes", label: "Themes", hint: "Shared topics and themes", placeholder: "e.g. Found family, adventure", wide: true },
  { key: "book_description", label: "Book description", hint: "Shared synopsis or catalogue note", placeholder: "Enter the description to use for every selected volume", wide: true },
];
type Run = (action: () => PromiseLike<{ error: unknown }>, success: string) => Promise<boolean>;

export function BulkEditVolumes({ ids, title, close, run, done }: { ids: number[]; title: string; close: () => void; run: Run; done: () => void }) {
  const [enabled, setEnabled] = useState<Field[]>([]);
  const [values, setValues] = useState<Record<Field, string>>({ series_name: "", age_rating: "", book_description: "", book_genre: "", demographic: "", themes: "", publisher: "", imprint: "", book_type: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const toggle = (field: Field) => setEnabled(current => current.includes(field) ? current.filter(item => item !== field) : [...current, field]);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !enabled.length) return;
    if (enabled.includes("age_rating") && !["0", "13", "16"].includes(values.age_rating)) {
      setError("Choose Everyone, Teen, or Older Teen."); return;
    }
    if (enabled.includes("book_type") && !values.book_type.trim()) {
      setError("Book type cannot be blank."); return;
    }
    const changes = Object.fromEntries(enabled.map(field => [field, field === "age_rating" ? Number(values[field]) : values[field]]));
    if (!window.confirm(`Update ${ids.length} books? Fields: ${enabled.join(", ")}. Other fields stay unchanged.`)) return;
    setBusy(true);
    const ok = await run(() => database().schema("sora_v2").rpc("admin_bulk_edit_catalog", { p_book_ids: ids, p_changes: changes }), `${ids.length} volume${ids.length === 1 ? "" : "s"} updated`);
    setBusy(false);
    if (ok) { done(); close(); }
  }
  return createPortal(<div className="fixed inset-0 z-[110] grid place-items-center bg-[#2b170c]/60 p-3 backdrop-blur-[3px] sm:p-6">
    <section role="dialog" aria-modal="true" aria-labelledby="bulk-edit-title" className="relative flex max-h-[calc(100dvh-2rem)] w-full max-w-3xl flex-col overflow-hidden rounded-[24px] border border-[#c99a5b] bg-[#fffdf9] text-[#54341f] shadow-[0_30px_90px_rgba(35,17,7,.42)]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(circle_at_85%_20%,rgba(225,164,61,.2),transparent_35%),linear-gradient(135deg,#fffaf0,#f7e5c9)]" />
      <header className="relative border-b border-[#dfc69f] px-5 py-5 sm:px-7 sm:py-6">
        <div className="pr-12">
          <p className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[.2em] text-[#a34b1d]"><Sparkles size={13} /> Catalogue tools</p>
          <h2 id="bulk-edit-title" className="mt-2 font-serif text-2xl font-semibold text-[#4c2d1b] sm:text-3xl">Bulk update catalogue</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#765640]">Choose the details that should match across these volumes. Every detail left unchecked keeps its current value.</p>
        </div>
        <button type="button" onClick={close} disabled={busy} aria-label="Close bulk editor" className="absolute right-5 top-5 grid h-10 w-10 place-items-center rounded-xl border border-[#d9bd94] bg-white/70 text-[#6a432b] transition hover:bg-white disabled:opacity-50"><X size={18} /></button>
        <div className="mt-5 flex w-fit max-w-full items-center gap-3 rounded-xl border border-[#d5ae71] bg-[#fff9ec]/90 px-3.5 py-2 shadow-sm">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#913b18] text-white"><Layers3 size={16} /></span>
          <span className="min-w-0 text-xs"><strong className="block text-sm text-[#4c2d1b]">{ids.length} volumes selected</strong><span className="block truncate text-[#8b6a50]">{title}</span></span>
        </div>
      </header>
      <form onSubmit={event => void save(event)} className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-7">
          <div className="mb-5 flex gap-3 rounded-xl border border-[#ecd9b7] bg-[#fff8e9] p-3.5 text-xs leading-5 text-[#765237]"><BookOpenCheck className="mt-0.5 shrink-0 text-[#a44a1c]" size={18} /><p><strong className="block text-[#56351f]">Select what you want to change</strong>Blank optional text fields will clear that detail from every selected volume.</p></div>
          <div className="grid gap-3 sm:grid-cols-2">{fields.map(({ key, label, hint, placeholder, wide }) => {
            const active = enabled.includes(key);
            const inputClass = "mt-3 w-full rounded-xl border border-[#d8bc94] bg-white px-3.5 py-3 text-sm text-[#4b301f] outline-none transition placeholder:text-[#aa927f] focus:border-[#a64c1d] focus:ring-2 focus:ring-[#d9964f]/20";
            return <div key={key} className={`${wide ? "sm:col-span-2" : ""} rounded-2xl border p-3.5 transition ${active ? "border-[#bd742b] bg-[#fff8eb] shadow-[0_6px_18px_rgba(139,72,22,.08)]" : "border-[#eadbc8] bg-[#fffdf9] hover:border-[#d7b98f]"}`}>
              <label htmlFor={`bulk-${key}`} className="flex cursor-pointer items-center gap-3">
                <input id={`bulk-${key}`} type="checkbox" checked={active} onChange={() => { toggle(key); setError(""); }} className="sr-only" />
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg border transition ${active ? "border-[#913b18] bg-[#913b18] text-white" : "border-[#cdb393] bg-white text-transparent"}`}><Check size={14} strokeWidth={3} /></span>
                <span className="min-w-0"><strong className="block text-sm text-[#52321f]">{label}</strong><span className="block text-[11px] text-[#92745d]">{hint}</span></span>
              </label>
              {active && (key === "age_rating" ? <AgeRatingSelect ariaLabel={label} value={values[key]} onChange={value => setValues(current => ({ ...current, [key]: value }))} className={inputClass} required />
                : key === "book_description" ? <textarea aria-label={label} value={values[key]} maxLength={5000} rows={4} onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))} className={inputClass} placeholder={placeholder} />
                : key === "book_type" ? <select aria-label={label} value={values[key]} onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))} className={inputClass} required><option value="">Choose a type</option><option>Manga</option><option>Light Novel</option><option>Adult Manga</option></select>
                : <input aria-label={label} type="text" maxLength={key === "book_genre" ? 100 : 5000} value={values[key]} onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))} className={inputClass} placeholder={placeholder} />)}
            </div>;
          })}</div>
          {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{error}</p>}
        </div>
        <footer className="flex shrink-0 flex-col gap-3 border-t border-[#e4d1b7] bg-[#fffaf2] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <p className="text-xs text-[#876a53]"><strong className="text-[#573722]">{enabled.length} {enabled.length === 1 ? "detail" : "details"}</strong> will be applied to {ids.length} volumes</p>
          <div className="flex gap-2 sm:justify-end"><button type="button" onClick={close} disabled={busy} className="min-h-11 flex-1 rounded-xl border border-[#d7bea0] bg-white px-5 text-xs font-bold text-[#65442e] transition hover:bg-[#f9efe2] disabled:opacity-50 sm:flex-none">Cancel</button><button type="submit" disabled={busy || !enabled.length} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#943b16] px-5 text-xs font-bold text-white shadow-[0_7px_18px_rgba(124,48,16,.22)] transition hover:bg-[#7d3012] disabled:cursor-not-allowed disabled:bg-[#cba08d] disabled:shadow-none sm:flex-none">{busy ? <><LoaderCircle size={15} className="animate-spin" />Saving changes…</> : `Update ${ids.length} volumes`}</button></div>
        </footer>
      </form>
    </section>
  </div>, document.body);
}
