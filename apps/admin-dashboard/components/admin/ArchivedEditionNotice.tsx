"use client";
import { useState } from "react";
import { database } from "../../lib/supabase";

export function ArchivedEditionNotice({ bookId, onRestored }: { bookId: number; onRestored: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function restore() {
    if (busy || !window.confirm("Restore this existing edition? Its original physical copies and their current inventory statuses are retained. This does not register another copy.")) return;
    setBusy(true); setError("");
    try {
      const result = await database().schema("sora_v2").rpc("admin_set_book_archived", { p_book_ids: [bookId], p_archived: false });
      if (result.error) throw result.error;
      onRestored();
    } catch { setError("Could not restore this edition. Check your staff access and try again."); }
    finally { setBusy(false); }
  }
  return <div className="my-3 rounded-xl border border-[#d9b785] bg-[#f7ead4] p-3 text-xs text-[#65432d]">
    <strong>Existing archived edition</strong><p className="mt-1">This ISBN is already in your archived collection. Restore it to use the existing record. Adding a new physical copy is a separate step.</p>
    <button type="button" disabled={busy} onClick={() => void restore()} className="mt-2 min-h-10 rounded-lg bg-[#a83d12] px-3 font-bold text-white disabled:opacity-50">{busy ? "Restoring…" : "Restore edition"}</button>
    {error && <p role="alert" className="mt-2 text-rose-700">{error}</p>}
  </div>;
}
