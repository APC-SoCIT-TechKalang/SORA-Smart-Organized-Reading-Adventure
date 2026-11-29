"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, Check, ChevronLeft, ChevronRight, Gift, Nfc, QrCode, Search, X } from "lucide-react";
import { subscribeToCardScanner } from "../../lib/card-scanner";
import { identifyReaderCard } from "../../lib/reader-card-identity";
import { database, errorMessage } from "../../lib/supabase";
import type { DashboardData, Reader, Reward } from "./dashboard-data";

type Receipt = { reference: string; reward_name: string; points_used: number };
const pageSize = 8;
const fieldClass = "min-h-11 w-full rounded-xl border border-[#dfcdbb] bg-white px-3 text-sm outline-none focus:border-[#c4800c] focus:ring-2 focus:ring-[#c4800c]/20";

export function CounterRewardRedemption({ data, onComplete, onClose }: { data: DashboardData; onComplete: () => Promise<void>; onClose: () => void }) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [reader, setReader] = useState<Reader | null>(null);
  const [method, setMethod] = useState<"Physical RFID" | "Digital QR" | "Manual search" | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [rewardId, setRewardId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [rewardSearch, setRewardSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [page, setPage] = useState(0);
  const [handoff, setHandoff] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const requestKey = useRef(crypto.randomUUID());
  const locked = useRef(false);
  const video = useRef<HTMLVideoElement>(null);
  const cameraStop = useRef<(() => void) | null>(null);
  const cameraGeneration = useRef(0);
  const closeButton = useRef<HTMLButtonElement>(null);
  const firstFocus = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const reward = data.rewards.find(item => item.reward_id === rewardId) ?? null;
  const categories = useMemo(() => [...new Set(data.rewards.map(item => item.reward_category))], [data.rewards]);
  const candidates = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (term.length < 2) return [];
    return data.readers.filter(item => item.is_active && item.roles?.name === "reader" &&
      (`${item.first_name} ${item.last_name}`.toLowerCase().includes(term) ||
        item.user_id.toLowerCase().includes(term) ||
        data.libraryCards.some(card => card.user_id === item.user_id && card.librarycard_rfid?.toLowerCase().includes(term))))
      .slice(0, 12);
  }, [data.readers, data.libraryCards, search]);
  const filteredRewards = useMemo(() => data.rewards.filter(item =>
    (category === "All" || item.reward_category === category) &&
    item.reward_name.toLowerCase().includes(rewardSearch.toLowerCase())
  ), [data.rewards, category, rewardSearch]);
  const visibleRewards = filteredRewards.slice(page * pageSize, (page + 1) * pageSize);
  const maxPage = Math.max(0, Math.ceil(filteredRewards.length / pageSize) - 1);

  const stopCamera = useCallback(() => {
    cameraGeneration.current += 1;
    cameraStop.current?.();
    cameraStop.current = null;
    if (video.current?.srcObject instanceof MediaStream)
      video.current.srcObject.getTracks().forEach(track => track.stop());
    if (video.current) video.current.srcObject = null;
    setCameraOpen(false);
  }, []);
  const close = useCallback(() => {
    if (locked.current) return;
    stopCamera();
    onClose();
  }, [onClose, stopCamera]);
  useEffect(() => {
    returnFocus.current = document.activeElement as HTMLElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    firstFocus.current?.focus();
    return () => {
      stopCamera();
      document.body.style.overflow = previousOverflow;
      returnFocus.current?.focus();
    };
  }, [stopCamera]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); close(); }
      if (event.key !== "Tab") return;
      const root = closeButton.current?.closest('[role="dialog"]');
      const focusable = root?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled])');
      if (!focusable?.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const chooseReader = useCallback(async (next: Reader) => {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError(""); stopCamera();
    try {
      const result = await database().schema("sora_v2").rpc("admin_reader_reward_balance", { p_reader_id: next.user_id });
      if (result.error) throw result.error;
      setReader(next); setMethod("Manual search"); setBalance(Number(result.data)); setRewardId(null); setHandoff(false);
      requestKey.current = crypto.randomUUID(); setStep(2);
    } catch (cause) { setError(errorMessage(cause)); }
    finally { locked.current = false; setBusy(false); }
  }, [stopCamera]);
  const processScan = useCallback(async (payload: string) => {
    if (locked.current || step !== 1) return;
    locked.current = true; setBusy(true); setError("");
    try {
      const card = await identifyReaderCard(payload);
      const found = data.readers.find(item => item.user_id === card.user_id);
      if (!found) throw new Error("Card verified, but this reader is not in the current directory. Refresh and try again.");
      const result = await database().schema("sora_v2").rpc("admin_reader_reward_balance", { p_reader_id: found.user_id });
      if (result.error) throw result.error;
      stopCamera(); setReader(found); setMethod(card.method); setBalance(Number(result.data)); setRewardId(null);
      setHandoff(false); requestKey.current = crypto.randomUUID(); setStep(2);
    } catch (cause) { setError(errorMessage(cause)); }
    finally { locked.current = false; setBusy(false); }
  }, [data.readers, step, stopCamera]);
  useEffect(() => {
    if (step !== 1 || receipt) return;
    return subscribeToCardScanner(payload => void processScan(payload));
  }, [step, receipt, processScan]);
  const openCamera = async () => {
    if (busy || cameraOpen) return;
    const generation = ++cameraGeneration.current;
    setError(""); setCameraOpen(true);
    try {
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      if (generation !== cameraGeneration.current || !video.current) return;
      const scanner = new BrowserMultiFormatReader(undefined, { delayBetweenScanAttempts: 200, delayBetweenScanSuccess: 750 });
      const controls = await scanner.decodeFromConstraints(
        { video: { facingMode: "environment" }, audio: false }, video.current!,
        result => { if (result) void processScan(result.getText()); }
      );
      if (generation !== cameraGeneration.current) controls.stop();
      else cameraStop.current = () => controls.stop();
    } catch (cause) {
      if (generation === cameraGeneration.current) { stopCamera(); setError(errorMessage(cause)); }
    }
  };
  const selectReward = (item: Reward) => {
    if (!item.is_available || item.stock_quantity < 1 || balance === null || balance < item.points_cost) return;
    setRewardId(item.reward_id); setHandoff(false); requestKey.current = crypto.randomUUID(); setError("");
  };
  const confirm = async () => {
    if (!reader || !reward || !handoff || locked.current || receipt) return;
    locked.current = true; setBusy(true); setError("");
    try {
      // The RPC locks the reader and reward rows, checks points and stock, and records
      // the fulfilled redemption atomically using this stable idempotency key.
      const result = await database().schema("sora_v2").rpc("admin_redeem_reward_for_reader", {
        p_reader_id: reader.user_id, p_reward_id: reward.reward_id, p_request_key: requestKey.current,
      });
      if (result.error) throw result.error;
      setReceipt(result.data as Receipt);
      setBalance(null);
      try {
        const latest = await database().schema("sora_v2").rpc("admin_reader_reward_balance", { p_reader_id: reader.user_id });
        if (!latest.error) setBalance(Number(latest.data));
      } catch { /* The confirmed receipt remains valid if a refresh fails. */ }
      try { await onComplete(); } catch { /* Receipt still confirms the committed transaction. */ }
    } catch (cause) { setError(errorMessage(cause)); }
    finally { locked.current = false; setBusy(false); }
  };
  const reset = () => {
    stopCamera(); setReader(null); setMethod(null); setBalance(null); setRewardId(null); setSearch(""); setRewardSearch("");
    setCategory("All"); setPage(0); setHandoff(false); setError(""); setReceipt(null);
    requestKey.current = crypto.randomUUID(); setStep(1);
    window.setTimeout(() => firstFocus.current?.focus(), 0);
  };
  const readerName = reader ? `${reader.first_name} ${reader.last_name}` : "";

  return createPortal(<div className="fixed inset-0 z-[100] grid place-items-center bg-[#24140d]/75 p-0 backdrop-blur-sm sm:p-3" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="counter-reward-title" aria-describedby="counter-reward-description" className="flex h-[100dvh] max-h-[100dvh] w-full max-w-3xl flex-col overflow-hidden border border-[#d9b56f] bg-[#fffaf3] shadow-[0_28px_80px_rgba(32,18,8,.38)] sm:h-auto sm:max-h-[90dvh] sm:rounded-[22px]">
      <header className="flex shrink-0 items-start justify-between gap-4 border-b border-[#dfcdbb] bg-[#4a2c1e] px-5 py-4 text-[#fff8eb] sm:px-7">
        <div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-[#f2c873]">Librarian counter</p><h2 id="counter-reward-title" className="mt-1 font-serif text-2xl font-semibold sm:text-3xl">Redeem for a Reader</h2><p id="counter-reward-description" className="mt-1 text-xs text-[#f2d9b0]">Identify, select, and redeem.</p></div>
        <button ref={closeButton} type="button" onClick={close} aria-label="Close redemption" className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[#d9b56f]/50 text-[#f2c873] hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#f2c873]"><X size={18}/></button>
      </header>
      {!receipt && <nav aria-label="Redemption progress" className="grid shrink-0 grid-cols-3 border-b border-[#eadfd3] bg-[#fbf0de] text-center text-[10px] font-bold sm:text-xs">
        {["1. Identify reader", "2. Select reward", "3. Confirm"].map((label, index) => <span key={label} aria-current={step === index + 1 ? "step" : undefined} className={`px-1 py-3 ${step === index + 1 ? "border-b-[3px] border-[#c4800c] text-[#6a321b]" : "text-[#806b59]"}`}>{label}</span>)}
      </nav>}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-7">
        {receipt ? <div role="status" className="mx-auto max-w-md py-8 text-center"><span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-emerald-100 text-emerald-700"><Check size={30}/></span><h3 className="mt-4 font-serif text-2xl">Redemption successful</h3><p className="mt-2 text-sm">Reward handed over and redemption completed.</p><p className="mt-2 text-sm font-semibold">{readerName} · {receipt.reward_name}</p><p className="mt-2 text-sm font-bold">{receipt.points_used.toLocaleString()} points deducted</p>{balance !== null && <p className="mt-1 text-sm">Remaining balance: <strong>{balance.toLocaleString()} pts</strong></p>}<p className="mt-1 break-all font-mono text-xs text-[#806b59]">Reference: {receipt.reference}</p><div className="mt-6 flex flex-wrap justify-center gap-2"><button type="button" onClick={reset} className="min-h-11 rounded-xl bg-[#953410] px-5 font-bold text-white">Redeem for Another Reader</button><button type="button" onClick={close} className="min-h-11 rounded-xl border border-[#dfcdbb] bg-white px-5 font-bold">Close</button></div></div> : <>
          {step === 1 && <div className="space-y-5">
            <p className="text-sm text-[#6f5543]">Tap an RFID card or scan a Digital ID. Scanner input is heard anywhere on this screen.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-[#d7a45c] bg-[#fff2d9] p-5"><Nfc className="text-[#c4800c]"/><strong className="mt-3 block font-serif text-lg">Tap physical ID</strong><span className="text-xs text-[#806b59]">Use the connected RFID reader.</span></div>
              <div className="rounded-2xl border border-[#dfcdbb] bg-white p-5"><QrCode className="text-[#c4800c]"/><strong className="mt-3 block font-serif text-lg">Scan Digital ID</strong><span className="block text-xs text-[#806b59]">Scan the reader&apos;s QR code.</span><button type="button" onClick={() => void openCamera()} disabled={busy || cameraOpen} className="mt-3 min-h-11 rounded-lg border border-[#c4800c] px-3 text-xs font-bold text-[#6a321b] disabled:opacity-50"><Camera size={16} className="mr-2 inline text-[#c4800c]"/>Open camera</button></div>
            </div>
            {cameraOpen && <div className="rounded-xl bg-[#321b0f] p-3"><video ref={video} muted playsInline className="mx-auto max-h-56 w-full rounded-lg object-contain"/><button type="button" onClick={stopCamera} className="mt-2 min-h-10 rounded-lg bg-white px-3 text-sm font-bold">Stop camera</button></div>}
            <div><label htmlFor="reward-reader-search" className="block text-sm font-bold">Or find manually</label><div className="mt-2 flex items-center gap-2 rounded-xl border border-[#dfcdbb] bg-white px-3"><Search size={17} className="text-[#c4800c]"/><input ref={firstFocus} id="reward-reader-search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search reader by name or ID" className="min-h-11 w-full bg-transparent text-sm outline-none"/></div>
              {search.trim().length >= 2 && <div className="mt-2 max-h-40 overflow-y-auto rounded-xl border border-[#eadfd3] bg-white">{candidates.length ? candidates.map(item => <button key={item.user_id} type="button" onClick={() => void chooseReader(item)} disabled={busy} className="flex min-h-11 w-full items-center justify-between border-b border-[#eadfd3] px-3 text-left text-sm hover:bg-[#fff2d9]"><span>{item.first_name} {item.last_name}</span><span className="font-mono text-xs text-[#806b59]">{item.user_id.slice(0, 8)}</span></button>) : <p className="p-3 text-sm text-[#806b59]">No active readers found.</p>}</div>}
            </div>
          </div>}
          {step === 2 && <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#f7ead8] p-4 text-sm"><div><strong className="block">{readerName}</strong><span className="text-xs text-[#806b59]">{method} · ID {reader?.user_id.slice(0, 8)}</span></div><span>Available: <strong className="tabular-nums">{balance?.toLocaleString() ?? "Loading"} pts</strong></span><button type="button" onClick={reset} className="min-h-10 rounded-lg border border-[#dfcdbb] bg-white px-3 font-bold">Change Reader</button></div>
            <div className="flex flex-col gap-3 sm:flex-row"><input aria-label="Search rewards" value={rewardSearch} onChange={event => { setRewardSearch(event.target.value); setPage(0); }} placeholder="Find a reward" className={fieldClass}/><select aria-label="Reward category" value={category} onChange={event => { setCategory(event.target.value); setPage(0); }} className={`${fieldClass} sm:max-w-40`}><option>All</option>{categories.map(value => <option key={value}>{value}</option>)}</select></div>
            <div className="grid gap-2 sm:grid-cols-2">{visibleRewards.map(item => { const unavailable = !item.is_available || item.stock_quantity < 1; const unaffordable = balance === null || balance < item.points_cost; return <button key={item.reward_id} type="button" disabled={unavailable || unaffordable} onClick={() => selectReward(item)} aria-pressed={rewardId === item.reward_id} className={`flex min-w-0 items-center gap-3 rounded-xl border p-2 text-left transition hover:border-[#c4800c] focus-visible:outline-2 focus-visible:outline-[#c4800c] disabled:cursor-not-allowed disabled:opacity-55 ${rewardId === item.reward_id ? "border-[#c4800c] bg-[#fff0d0]" : "border-[#eadfd3] bg-white"}`}><span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-[#f7ead8]">{item.image_url ? <img src={item.image_url} alt="" className="h-full w-full object-cover"/> : <Gift size={23} className="text-[#c4800c]"/>}</span><span className="min-w-0"><strong className="block break-words text-sm">{item.reward_name}</strong><small className="block text-[#806b59]">{item.points_cost.toLocaleString()} pts · {!item.is_available ? "Unavailable" : item.stock_quantity < 1 ? "Out of stock" : `${item.stock_quantity} in stock`}{!unavailable && unaffordable && balance !== null ? ` · ${Math.max(0, item.points_cost - balance).toLocaleString()} more points needed` : ""}</small></span></button>; })}</div>
            {!filteredRewards.length && <p className="rounded-xl bg-[#f7ead8] p-4 text-sm">{data.rewards.length ? "No rewards match this search." : "No rewards are currently available."}</p>}
            {maxPage > 0 && <div className="flex items-center justify-between text-xs"><span>{page * pageSize + 1}–{Math.min(filteredRewards.length, (page + 1) * pageSize)} of {filteredRewards.length}</span><div className="flex gap-2"><button type="button" onClick={() => setPage(value => Math.max(0, value - 1))} disabled={page === 0} aria-label="Previous rewards" className="grid h-10 w-10 place-items-center rounded-lg border border-[#dfcdbb] disabled:opacity-40"><ChevronLeft size={16}/></button><button type="button" onClick={() => setPage(value => Math.min(maxPage, value + 1))} disabled={page === maxPage} aria-label="Next rewards" className="grid h-10 w-10 place-items-center rounded-lg border border-[#dfcdbb] disabled:opacity-40"><ChevronRight size={16}/></button></div></div>}
          </div>}
          {step === 3 && reader && reward && <div className="space-y-4"><h3 className="font-serif text-xl">Review the handoff</h3><dl className="divide-y divide-[#eadfd3] rounded-xl border border-[#eadfd3] bg-white px-4 text-sm">{[["Reader", readerName], ["Reward", reward.reward_name], ["Quantity", "1"], ["Points to deduct", `${reward.points_cost.toLocaleString()} pts`], ["Available points", `${balance?.toLocaleString()} pts`], ["Expected balance", `${Math.max(0, (balance ?? 0) - reward.points_cost).toLocaleString()} pts`], ["Stock after handoff", String(Math.max(0, reward.stock_quantity - 1))]].map(([term, value]) => <div key={term} className="flex flex-wrap justify-between gap-2 py-3"><dt className="text-[#806b59]">{term}</dt><dd className="font-semibold tabular-nums">{value}</dd></div>)}</dl><label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#d7a45c] bg-[#fff2d9] p-4 text-sm"><input type="checkbox" checked={handoff} onChange={event => setHandoff(event.target.checked)} className="mt-0.5 h-5 w-5 accent-[#953410]"/><span>I have handed over the correct reward to the reader.</span></label><p className="text-xs text-[#806b59]">The final request checks the latest points and stock before deducting either.</p></div>}
          {busy && <p role="status" className="mt-4 text-sm text-[#6a321b]">Verifying…</p>}
          {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
        </>}
      </div>
      {!receipt && <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#eadfd3] bg-[#fffaf3] px-5 py-4 sm:px-7">
        <button type="button" onClick={step === 1 ? close : () => { setError(""); setStep(step === 3 ? 2 : 1); }} disabled={busy} className="min-h-11 rounded-xl border border-[#dfcdbb] bg-white px-4 text-sm font-bold disabled:opacity-50">{step === 1 ? "Cancel" : "Back"}</button>
        {step === 2 && <button type="button" onClick={() => { setError(""); setStep(3); }} disabled={!reward || busy} className="min-h-11 rounded-xl bg-[#953410] px-5 text-sm font-bold text-white disabled:opacity-40">Review redemption</button>}
        {step === 3 && <button type="button" onClick={() => void confirm()} disabled={!handoff || busy} className="min-h-11 rounded-xl bg-[#953410] px-5 text-sm font-bold text-white disabled:opacity-40">{busy ? "Processing redemption…" : "Confirm Handoff & Redeem"}</button>}
      </footer>}
    </section>
  </div>, document.body);
}
