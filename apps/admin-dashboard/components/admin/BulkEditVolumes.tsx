"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BookOpenCheck, Check, Layers3, LoaderCircle, Package, Sparkles, X } from "lucide-react";
import { database } from "../../lib/supabase";
import { AgeRatingSelect } from "./AgeRatingSelect";
import { copyStatusOptions } from "./EditCopyLocation";

type Field = "series_name" | "age_rating" | "book_description" | "book_genre" | "demographic" | "themes" | "publisher" | "imprint" | "book_type";
type InventoryField = "shelf_location" | "copy_status" | "condition_notes";
type Preview = { volumes: number; copies: number; protected: number; unassigned: number; eligible: number; shelves: string[] };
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
  const [inventoryEnabled, setInventoryEnabled] = useState<InventoryField[]>([]);
  const [inventoryValues, setInventoryValues] = useState<Record<InventoryField, string>>({ shelf_location: "", copy_status: "", condition_notes: "" });
  const [clearNotes, setClearNotes] = useState(false);
  const [previewResult, setPreviewResult] = useState<{ key: string; data: Preview | null; error: string } | null>(null);
  const [values, setValues] = useState<Record<Field, string>>({ series_name: "", age_rating: "", book_description: "", book_genre: "", demographic: "", themes: "", publisher: "", imprint: "", book_type: "" });
  const [busy, setBusy] = useState(false);
  const savingRef = useRef(false);
  const [error, setError] = useState("");
  const toggle = (field: Field) => setEnabled(current => current.includes(field) ? current.filter(item => item !== field) : [...current, field]);
  const toggleInventory = (field: InventoryField) => { setInventoryEnabled(current => current.includes(field) ? current.filter(item => item !== field) : [...current, field]); setError(""); };
  const selectedIds = ids.join(",");
  const destinationSelected = inventoryEnabled.includes("shelf_location");
  const previewKey = JSON.stringify([selectedIds, destinationSelected, inventoryEnabled.length]);
  const currentPreview = previewResult?.key === previewKey ? previewResult : null;
  const preview = currentPreview?.data ?? null;
  const previewLoading = currentPreview === null;
  const previewError = currentPreview?.error ?? "";
  useEffect(() => {
    const controller = new AbortController();
    const changes = destinationSelected ? { shelf_location: "" } : inventoryEnabled.length ? { copy_status: "" } : {};
    void database().schema("sora_v2").rpc("admin_bulk_catalogue_inventory_preview", { p_book_ids: ids, p_inventory_changes: changes }).abortSignal(controller.signal).then(({ data, error: requestError }) => {
      if (controller.signal.aborted) return;
      setPreviewResult({ key: previewKey, data: requestError ? null : data as Preview, error: requestError?.message ?? "" });
    });
    return () => controller.abort();
    // A new selection or destination option changes the copy preview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIds, destinationSelected, inventoryEnabled.length, previewKey]);
  const invalidInventory = inventoryEnabled.length > 0 && (!preview || previewLoading || !!previewError || preview.copies === 0 || preview.protected > 0 || preview.unassigned > 0 || preview.copies > 5000);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (savingRef.current || busy || (!enabled.length && !inventoryEnabled.length) || invalidInventory) return;
    if (enabled.includes("age_rating") && !["0", "13", "16"].includes(values.age_rating)) {
      setError("Choose Everyone, Teen, or Older Teen."); return;
    }
    if (enabled.includes("book_type") && !values.book_type.trim()) {
      setError("Book type cannot be blank."); return;
    }
    if (destinationSelected && !inventoryValues.shelf_location) { setError("Choose a destination shelf."); return; }
    if (inventoryEnabled.includes("copy_status") && !inventoryValues.copy_status) { setError("Choose an inventory status."); return; }
    if (inventoryEnabled.includes("condition_notes") && !inventoryValues.condition_notes.trim() && !clearNotes) { setError("Enter condition notes or choose Clear existing notes."); return; }
    const changes = Object.fromEntries(enabled.map(field => [field, field === "age_rating" ? Number(values[field]) : values[field]]));
    const copyChanges = Object.fromEntries(inventoryEnabled.map(field => [field, field === "condition_notes" && clearNotes ? "" : inventoryValues[field]]));
    const summary = `${ids.length} volume${ids.length === 1 ? "" : "s"}${inventoryEnabled.length ? ` and ${preview?.copies.toLocaleString()} physical copies` : ""}`;
    if (!window.confirm(`Update ${summary}? Only checked fields will change. All changes are saved together.`)) return;
    savingRef.current = true;
    setBusy(true);
    try {
      const ok = await run(() => inventoryEnabled.length
        ? database().schema("sora_v2").rpc("admin_bulk_edit_catalog_inventory", { p_book_ids: ids, p_catalogue_changes: changes, p_inventory_changes: copyChanges })
        : database().schema("sora_v2").rpc("admin_bulk_edit_catalog", { p_book_ids: ids, p_changes: changes }), `${summary} updated`);
      if (ok) { done(); close(); }
      else setError("The update was not saved. Review the current copy statuses and try again.");
    } finally { savingRef.current = false; setBusy(false); }
  }
  return createPortal(<div className="fixed inset-0 z-[110] grid place-items-center bg-[#2b170c]/60 p-3 backdrop-blur-[3px] sm:p-6">
    <section role="dialog" aria-modal="true" aria-labelledby="bulk-edit-title" className="relative flex max-h-[calc(100dvh-2rem)] w-full max-w-3xl flex-col overflow-hidden rounded-[24px] border border-[#c99a5b] bg-[#fffdf9] text-[#54341f] shadow-[0_30px_90px_rgba(35,17,7,.42)]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(circle_at_85%_20%,rgba(225,164,61,.2),transparent_35%),linear-gradient(135deg,#fffaf0,#f7e5c9)]" />
      <header className="relative border-b border-[#dfc69f] px-5 py-5 sm:px-7 sm:py-6">
        <div className="pr-12">
          <p className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[.2em] text-[#a34b1d]"><Sparkles size={13} /> Catalogue tools</p>
          <h2 id="bulk-edit-title" className="mt-2 font-serif text-2xl font-semibold text-[#4c2d1b] sm:text-3xl">Bulk update catalogue</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#765640]">Update catalogue details and associated physical copies together. Unchecked fields keep their current values.</p>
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
          <h3 className="mb-3 font-serif text-xl font-semibold">Catalogue details</h3>
          <div className="grid gap-3 sm:grid-cols-2">{fields.map(({ key, label, hint, placeholder, wide }) => {
            const active = enabled.includes(key);
            const inputClass = "mt-3 w-full rounded-xl border border-[#d8bc94] bg-white px-3.5 py-3 text-sm text-[#4b301f] outline-none transition placeholder:text-[#aa927f] focus:border-[#a64c1d] focus:ring-2 focus:ring-[#d9964f]/20";
            return <div key={key} className={`${wide ? "sm:col-span-2" : ""} rounded-2xl border p-3.5 transition ${active ? "border-[#bd742b] bg-[#fff8eb] shadow-[0_6px_18px_rgba(139,72,22,.08)]" : "border-[#eadbc8] bg-[#fffdf9] hover:border-[#d7b98f]"}`}>
              <label htmlFor={`bulk-${key}`} className="flex cursor-pointer items-center gap-3">
                <input id={`bulk-${key}`} type="checkbox" checked={active} onChange={() => { toggle(key); setError(""); }} className="peer sr-only" />
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg border transition peer-focus-visible:ring-2 peer-focus-visible:ring-[#a64c1d] peer-focus-visible:ring-offset-2 ${active ? "border-[#913b18] bg-[#913b18] text-white" : "border-[#cdb393] bg-white text-transparent"}`}><Check size={14} strokeWidth={3} /></span>
                <span className="min-w-0"><strong className="block text-sm text-[#52321f]">{label}</strong><span className="block text-[11px] text-[#92745d]">{hint}</span></span>
              </label>
              {active && (key === "age_rating" ? <AgeRatingSelect ariaLabel={label} value={values[key]} onChange={value => setValues(current => ({ ...current, [key]: value }))} className={inputClass} required />
                : key === "book_description" ? <textarea aria-label={label} value={values[key]} maxLength={5000} rows={4} onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))} className={inputClass} placeholder={placeholder} />
                : key === "book_type" ? <select aria-label={label} value={values[key]} onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))} className={inputClass} required><option value="">Choose a type</option><option>Manga</option><option>Light Novel</option><option>Adult Manga</option></select>
                : <input aria-label={label} type="text" maxLength={key === "book_genre" ? 100 : 5000} value={values[key]} onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))} className={inputClass} placeholder={placeholder} />)}
            </div>;
          })}</div>
          <div className="mt-7 border-t border-[#eadbc8] pt-5"><h3 className="flex items-center gap-2 font-serif text-xl font-semibold"><Package size={19} className="text-[#b27b19]" />Physical inventory</h3><p className="mt-1 text-xs leading-5 text-[#876a53]">Apply changes to eligible physical copies of the selected volumes. Active reader loans remain protected and cannot be reassigned.</p></div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">{([
            ["shelf_location", "Destination shelf", "Move associated copies"],
            ["copy_status", "New status", "Update associated copies"],
            ["condition_notes", "Condition notes", "Replace or clear notes on associated copies"],
          ] as [InventoryField, string, string][]).map(([key, label, hint]) => {
            const active = inventoryEnabled.includes(key);
            const inventoryInputClass = "mt-3 min-h-11 w-full rounded-xl border border-[#d8bc94] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#a64c1d] focus:ring-2 focus:ring-[#d9964f]/20";
            return <div key={key} className={`rounded-2xl border p-3.5 ${active ? "border-[#bd742b] bg-[#fff8eb]" : "border-[#eadbc8] bg-[#fffdf9]"}`}>
              <label htmlFor={`bulk-${key}`} className="flex cursor-pointer items-center gap-3"><input id={`bulk-${key}`} type="checkbox" checked={active} onChange={() => toggleInventory(key)} className="peer sr-only" /><span className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg border peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#913b18] ${active ? "border-[#913b18] bg-[#913b18] text-white" : "border-[#cdb393] bg-white text-transparent"}`}><Check size={14} strokeWidth={3} /></span><span><strong className="block text-sm">{label}</strong><span className="block text-[11px] text-[#92745d]">{hint}</span></span></label>
              {active && (key === "shelf_location" ? <><select aria-label={label} required value={inventoryValues[key]} onChange={event => setInventoryValues(current => ({ ...current, [key]: event.target.value }))} className={inventoryInputClass}><option value="">Choose a shelf</option>{(preview?.shelves ?? []).map(shelf => <option key={shelf} value={shelf}>{shelf}</option>)}</select>{preview && preview.shelves.length === 0 && <p className="mt-2 text-xs text-rose-700">No existing shelf locations were found.</p>}</> : key === "copy_status" ? <select aria-label={label} required value={inventoryValues[key]} onChange={event => setInventoryValues(current => ({ ...current, [key]: event.target.value }))} className={inventoryInputClass}><option value="">Choose a status</option>{copyStatusOptions.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select> : <><textarea aria-label={label} maxLength={5000} rows={3} value={inventoryValues[key]} disabled={clearNotes} onChange={event => setInventoryValues(current => ({ ...current, [key]: event.target.value }))} className={inventoryInputClass} placeholder="Enter condition notes..." /><label className="mt-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={clearNotes} onChange={event => setClearNotes(event.target.checked)} />Clear existing notes</label></>)}
            </div>;
          })}</div>
          <div className="mt-4 rounded-xl border border-[#dfc69f] bg-[#fff8e9] px-4 py-3" aria-live="polite">
            <strong className="block text-sm">Update preview</strong>
            {previewLoading ? <p className="mt-2 text-xs">Checking current inventory...</p> : previewError ? <p className="mt-2 text-xs text-rose-700">Preview unavailable: {previewError}</p> : preview ? <>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                {([
                  ["Selected volumes", preview.volumes],
                  ["Physical copies", preview.copies],
                  ["Eligible copies", preview.eligible],
                  ["Protected copies", preview.protected],
                  ["Catalogue fields", enabled.length],
                  ["Inventory fields", inventoryEnabled.length],
                ] as [string, number][]).map(([label, count]) => <div key={label} className="rounded-lg border border-[#e8d5b8] bg-white/70 px-3 py-2"><dt className="text-[#876a53]">{label}</dt><dd className="mt-0.5 font-bold tabular-nums text-[#4c2d1b]">{label === "Eligible copies" && inventoryEnabled.length === 0 ? "—" : count.toLocaleString()}</dd></div>)}
              </dl>
              {inventoryEnabled.length > 0 && (preview.protected > 0 || preview.unassigned > 0 || preview.copies === 0 || preview.copies > 5000) && <p className="mt-3 text-xs leading-5 text-rose-700">{preview.protected > 0 ? `${preview.protected} protected copies. ` : ""}{preview.unassigned > 0 ? `${preview.unassigned} copies need a destination shelf. ` : ""}{preview.copies === 0 ? "No physical copies to update. " : ""}{preview.copies > 5000 ? "Select at most 5,000 copies. " : ""}Resolve these before updating inventory.</p>}
            </> : null}
          </div>
          {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{error}</p>}
        </div>
        <footer className="flex shrink-0 flex-col gap-3 border-t border-[#e4d1b7] bg-[#fffaf2] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <p className="text-xs text-[#876a53]"><strong className="text-[#573722]">{enabled.length + inventoryEnabled.length} fields</strong> selected</p>
          <div className="flex gap-2 sm:justify-end"><button type="button" onClick={close} disabled={busy} className="min-h-11 flex-1 rounded-xl border border-[#d7bea0] bg-white px-5 text-xs font-bold text-[#65442e] transition hover:bg-[#f9efe2] disabled:opacity-50 sm:flex-none">Cancel</button><button type="submit" disabled={busy || (!enabled.length && !inventoryEnabled.length) || invalidInventory} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#943b16] px-5 text-xs font-bold text-white shadow-[0_7px_18px_rgba(124,48,16,.22)] transition hover:bg-[#7d3012] disabled:cursor-not-allowed disabled:bg-[#cba08d] disabled:shadow-none sm:flex-none">{busy ? <><LoaderCircle size={15} className="animate-spin" />Saving changes…</> : "Apply changes"}</button></div>
        </footer>
      </form>
    </section>
  </div>, document.body);
}
