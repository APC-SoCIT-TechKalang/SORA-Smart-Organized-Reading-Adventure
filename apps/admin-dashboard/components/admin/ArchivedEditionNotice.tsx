"use client";
import { useState } from "react";
import { database } from "../../lib/supabase";
import { ConfirmRemoval } from "./ConfirmRemoval";

export function ArchivedEditionNotice({ bookId, onRestored, title, author, cover, isbn }: { bookId: number; onRestored: () => void; title?: string; author?: string; cover?: string; isbn?: string }) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  async function restore() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await database().schema("sora_v2").rpc("admin_set_book_archived", { p_book_ids: [bookId], p_archived: false });
      if (result.error) throw result.error;
      onRestored();
    } catch { throw new Error("Could not restore this edition. Check your staff access and try again."); }
    finally { setBusy(false); }
  }
  return <div className="my-3 rounded-xl border border-[#d9b785] bg-[#f7ead4] p-3 text-xs text-[#65432d]">
    <strong>Existing archived edition</strong><p className="mt-1">This ISBN is already in your archived collection. Restore it to use the existing record. Adding a new physical copy is a separate step.</p>
    <button type="button" disabled={busy} onClick={() => setConfirmOpen(true)} className="mt-2 min-h-11 rounded-lg bg-[#a83d12] px-4 font-bold text-white hover:bg-[#89310e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a83d12] disabled:opacity-50">Restore edition</button>
    {confirmOpen && <ConfirmRemoval intent="restore" title="Restore this edition?" description="Return this edition to the active catalog. Its existing copies keep their current inventory status and reading history. You can add another physical copy after restoring." name={title} author={author} cover={cover} detail={isbn ? `ISBN ${isbn}` : "Existing archived edition"} confirmLabel="Restore edition" onConfirm={restore} onClose={() => setConfirmOpen(false)} />}
  </div>;
}
