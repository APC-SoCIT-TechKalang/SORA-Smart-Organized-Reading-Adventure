"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { database } from "../../lib/supabase";

type Field = "age_rating" | "book_description" | "book_genre" | "demographic" | "themes" | "publisher" | "imprint" | "book_type";
const fields: { key: Field; label: string }[] = [
  { key: "age_rating", label: "Minimum age" },
  { key: "book_description", label: "Book description" },
  { key: "book_genre", label: "Genre" },
  { key: "demographic", label: "Demographic" },
  { key: "themes", label: "Themes" },
  { key: "publisher", label: "Publisher" },
  { key: "imprint", label: "Imprint" },
  { key: "book_type", label: "Book type" },
];
type Run = (action: () => PromiseLike<{ error: unknown }>, success: string) => Promise<boolean>;

export function BulkEditVolumes({ ids, title, close, run, done }: { ids: number[]; title: string; close: () => void; run: Run; done: () => void }) {
  const [enabled, setEnabled] = useState<Field[]>([]);
  const [values, setValues] = useState<Record<Field, string>>({ age_rating: "", book_description: "", book_genre: "", demographic: "", themes: "", publisher: "", imprint: "", book_type: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const toggle = (field: Field) => setEnabled(current => current.includes(field) ? current.filter(item => item !== field) : [...current, field]);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !enabled.length) return;
    if (enabled.includes("age_rating") && !/^(?:0|[1-9]\d*)$/.test(values.age_rating)) {
      setError("Enter a whole number for minimum age."); return;
    }
    if (enabled.includes("age_rating") && Number(values.age_rating) > 120) {
      setError("Minimum age must be 120 or lower."); return;
    }
    if (enabled.includes("book_type") && !values.book_type.trim()) {
      setError("Book type cannot be blank."); return;
    }
    const changes = Object.fromEntries(enabled.map(field => [field, field === "age_rating" ? Number(values[field]) : values[field]]));
    setBusy(true);
    const ok = await run(() => database().schema("sora_v2").rpc("admin_bulk_edit_catalog", { p_book_ids: ids, p_changes: changes }), `${ids.length} volume${ids.length === 1 ? "" : "s"} updated`);
    setBusy(false);
    if (ok) { done(); close(); }
  }
  return createPortal(<div className="fixed inset-0 z-[110] grid place-items-center bg-[#2d190c]/50 p-3">
    <section role="dialog" aria-modal="true" aria-labelledby="bulk-edit-title" className="flex max-h-[calc(100dvh-2rem)] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-[#fffdf9] text-[#54341f] shadow-2xl">
      <header className="border-b border-[#eadbc9] bg-[#fff7e9] p-5">
        <h2 id="bulk-edit-title" className="font-serif text-2xl">Bulk edit volumes</h2>
        <p className="mt-1 text-sm">{ids.length} selected in {title}. Tick only the details to apply to every selected volume.</p>
      </header>
      <form onSubmit={event => void save(event)} className="min-h-0 overflow-y-auto p-5">
        <div className="space-y-3">{fields.map(({ key, label }) => <div key={key} className="rounded-xl border border-[#eadbc9] p-3">
          <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={enabled.includes(key)} onChange={() => toggle(key)} /> Change {label}</label>
          {enabled.includes(key) && (key === "book_description" ? <textarea aria-label={label} value={values[key]} maxLength={5000} rows={4} onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))} className="mt-2 w-full rounded-lg border border-[#dfcfbe] p-2 text-sm" placeholder="Blank clears the description" />
            : key === "book_type" ? <select aria-label={label} value={values[key]} onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))} className="mt-2 w-full rounded-lg border border-[#dfcfbe] p-2 text-sm" required><option value="">Choose type</option><option>Manga</option><option>Light Novel</option><option>Adult Manga</option></select>
            : <input aria-label={label} type={key === "age_rating" ? "number" : "text"} min={key === "age_rating" ? 0 : undefined} max={key === "age_rating" ? 120 : undefined} maxLength={key === "book_genre" ? 100 : 5000} value={values[key]} onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))} className="mt-2 w-full rounded-lg border border-[#dfcfbe] p-2 text-sm" placeholder={key === "age_rating" ? "Minimum age" : "Blank clears this field"} required={key === "age_rating"} />)}
        </div>)}</div>
        {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
        <footer className="mt-5 flex justify-end gap-2"><button type="button" onClick={close} disabled={busy} className="catalogue-control">Cancel</button><button type="submit" disabled={busy || !enabled.length} className="catalogue-control catalogue-primary disabled:opacity-50">{busy ? "Saving…" : `Update ${ids.length} volumes`}</button></footer>
      </form>
    </section>
  </div>, document.body);
}
