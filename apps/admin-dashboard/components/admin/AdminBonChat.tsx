"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, BarChart3, Check, ChevronRight, Clipboard, Edit3, LoaderCircle, Maximize2, MessageCircle, Minimize2, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { AnalyticsAnswer } from "./AnalyticsAnswer";
import type { ConversationPlan } from "../../lib/analytics-conversation";
import type { AnalyticsPresentation } from "../../lib/analytics-response";
import { AnalyticsMarkdown } from "./AnalyticsMarkdown";
import { database } from "../../lib/supabase";
import type { DashboardData } from "./dashboard-data";
import { AdminBonWidgets, friendlyAdminBonError, isAdminBonWidget, type AdminBonWidget } from "./AdminBonWidgets";

type ChatData = Pick<DashboardData, "books" | "copies" | "readers" | "memberAccounts" | "visits" | "logs" | "quests" | "enrollments">;
type QuestDraft = { title: string; description: string; requirement: string; difficulty: "Easy" | "Medium" | "Hard"; objectiveType: "BOOKS_READ"; targetValue: number; targetGenre: string; points: number; timeLimitDays: number; rationale: string; selected?: boolean; editing?: boolean; status?: "draft" | "approved" | "discarded" };
type ChatHistory = { role: "user" | "assistant"; content: string }[];
type Message = { private?: boolean; id: number; from: "bon" | "admin"; text: string; presentation?: AnalyticsPresentation; evidence?: string; drafts?: QuestDraft[]; source?: "ai" | "template"; ranking?: RankingMode; rankingShown?: number; widgets?: AdminBonWidget[]; retry?: { question: string; drafts: QuestDraft[]; history: ChatHistory } };
type RankingMode = "most" | "least";
type RankedBook = { id: number; title: string; sessions: number; hasCopies: boolean };

const BUTTON = 62;
const MARGIN = 10;
const starters = [
  { label: "Today's library activity", prompt: "Show today's analytics summary" },
  { label: "Most popular genres", prompt: "Which genres are most read?" },
  { label: "Reader engagement", prompt: "How many active readers and reading sessions do we have?" },
  { label: "Quest performance", prompt: "How is quest participation?" },
];
const questStarters = [
  "Generate balanced Easy, Medium, and Hard quests using our available catalog.",
  "Create quests that encourage readers to explore less popular available genres.",
  "Draft varied manga and light-novel quests for different reader difficulty levels.",
];
const regenerationPrompts = [
  "Create a materially different alternative quest. Change its concept and wording while keeping the same difficulty.",
  "Generate a fresh replacement quest with a different catalog genre or objective framing at the same difficulty.",
  "Replace this with a clearly distinct quest. Do not reuse its title, description, or genre unless the catalog offers no alternative.",
];

export function AdminBonChat({ data, onOpenAnalytics, onDataRequested }: {
  data: ChatData; onOpenAnalytics?: () => void; onDataRequested?: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [copied, setCopied] = useState<number | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const followBottom = useRef(true);
  const wasOpen = useRef(false);
  const copyTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 640px)");
    const update = () => setMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!open || !mobile) return;
    const panel = panelRef.current;
    const viewport = window.visualViewport;
    if (!panel) return;
    const update = () => {
      panel.style.setProperty("--bon-height", `${viewport?.height ?? window.innerHeight}px`);
      panel.style.setProperty("--bon-offset", `${viewport?.offsetTop ?? 0}px`);
    };
    update();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      document.body.style.overflow = previousOverflow;
      panel.style.removeProperty("--bon-height");
      panel.style.removeProperty("--bon-offset");
    };
  }, [open, mobile]);

  useEffect(() => {
    if (open) panelRef.current?.focus({ preventScroll: true });
    else if (wasOpen.current) launcherRef.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  useEffect(() => {
    if (open) void onDataRequested?.();
  }, [open, onDataRequested]);
  const plansRef = useRef<ConversationPlan[]>([]);
  const [followUpSuggestions, setFollowUpSuggestions] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const logRef = useRef<HTMLDivElement>(null);
  const messageContentRef = useRef<HTMLDivElement>(null);
  const scrollPosition = useRef(0);
  const requestLockRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dragState = useRef({ startX: 0, startY: 0, baseX: 0, baseY: 0, moved: false });
  const starterIndex = useRef(0);
  const regenerationIndex = useRef(0);

  const rankedBooks = useMemo<Record<RankingMode, RankedBook[]>>(() => {
    const counts = new Map<number, number>();
    data.logs.forEach(log => counts.set(log.book_id, (counts.get(log.book_id) ?? 0) + 1));
    const books = data.books.map(book => ({ id: book.book_id, title: book.title, sessions: counts.get(book.book_id) ?? 0, hasCopies: book.book_copies.length > 0 }));
    return {
      most: [...books].sort((a, b) => b.sessions - a.sessions || a.title.localeCompare(b.title)),
      least: [...books].sort((a, b) => a.sessions - b.sessions || a.title.localeCompare(b.title)),
    };
  }, [data]);

  function append(message: Message) {
    setMessages(current => [...current, message]);
  }

  const updateCard = (messageId: number, index: number, patch: Partial<QuestDraft>) => setMessages(current => current.map(message => message.id === messageId ? { ...message, drafts: message.drafts?.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item) } : message));
  const latestDrafts = () => [...messages].reverse().find(message => message.drafts?.some(item => item.status !== "discarded"))?.drafts?.filter(item => item.status !== "discarded") ?? [];

  async function saveQuest(item: QuestDraft, approve: boolean, source: "ai"|"template" = "ai") {
    const created = await database().schema("sora_v2").rpc("admin_create_quest_draft", { p_name:item.title,p_difficulty:item.difficulty,p_description:item.description,p_objective_type:item.objectiveType,p_target_value:item.targetValue,p_points:item.points,p_days:item.timeLimitDays,p_target_genre:item.targetGenre||null,p_source:source.toUpperCase(),p_feasibility:item.rationale,p_feedback_context:"Approved or edited in BON conversation" });
    if (created.error) throw created.error;
    if (approve) { const reviewed = await database().schema("sora_v2").rpc("admin_review_quest", { p_quest_id:Number(created.data),p_decision:"VERIFIED",p_note:"Approved from BON quest review" }); if (reviewed.error) throw reviewed.error; }
  }

  async function approveCards(messageId: number, indexes: number[]) {
    if (busy || requestLockRef.current) return;
    const message = messages.find(item => item.id === messageId);
    const drafts = message?.drafts;
    if (!drafts) return;
    const pending = indexes.filter(index => drafts[index]?.status === "draft");
    if (!pending.length) return;
    requestLockRef.current = true;
    setBusy(true);
    try {
      for (const index of pending) {
        await saveQuest(drafts[index], true, message?.source ?? "ai");
        updateCard(messageId, index, { status: "approved", selected: false });
        window.dispatchEvent(new Event("quest-data-changed"));
      }
      append({ id: Date.now(), from: "bon", text: `Approved ${pending.length} quest${pending.length === 1 ? "" : "s"} into the level-based quest pool.` });
    } catch (cause) {
      append({ id: Date.now(), from: "bon", text: friendlyAdminBonError(cause) });
    } finally {
      setBusy(false);
      requestLockRef.current = false;
    }
  }

  useEffect(() => {
    if (!open) return;
    const log = logRef.current;
    const content = messageContentRef.current;
    if (!log || !content) return;
    const update = () => {
      if (followBottom.current) log.scrollTop = log.scrollHeight;
    };
    log.scrollTop = followBottom.current ? log.scrollHeight : scrollPosition.current;
    const observer = new ResizeObserver(update);
    observer.observe(log);
    observer.observe(content);
    return () => observer.disconnect();
  }, [open]);

  useEffect(() => {
    const input = inputRef.current;
    if (!input || !open) return;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
  }, [draft, open, expanded]);

  function trackScroll(event: React.UIEvent<HTMLDivElement>) {
    const log = event.currentTarget;
    scrollPosition.current = log.scrollTop;
    const nearEnd = log.scrollHeight - log.clientHeight - log.scrollTop < 48;
    followBottom.current = nearEnd;
    setAtBottom(nearEnd);
  }

  function jumpToLatest() {
    followBottom.current = true;
    setAtBottom(true);
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }

  async function copyResponse(message: Message) {
    try {
      const presentation = message.presentation;
      const lines = [
        message.text,
        ...(presentation?.books.map(book => `${book.title}: ${book.sessions} sessions`) ?? []),
        ...(presentation?.metrics.map(metric => `${metric.label}: ${metric.value}`) ?? []),
        ...(presentation?.rows?.map(row => `${row.label}: ${row.value}`) ?? []),
        presentation?.interpretation,
        ...(presentation?.actions.map(action => action.title + ": " + action.explanation) ?? []),
        presentation?.note,
        message.evidence,
      ];
      await navigator.clipboard.writeText(lines.filter(Boolean).join("\n"));
      setCopied(message.id);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(null), 1500);
    } catch {
      setCopied(null);
    }
  }

  async function answer(question: string, refinementDrafts?: QuestDraft[], options?: { hideAdminMessage?: boolean; retry?: { id: number; history: ChatHistory } }) {
    if (busy || requestLockRef.current) return;
    requestLockRef.current = true;
    const isRegeneration = !options?.retry && Boolean(refinementDrafts?.length) && /\b(?:regenerate|alternative)\b/i.test(question);
    const effectiveQuestion = isRegeneration ? regenerationPrompts[regenerationIndex.current++ % regenerationPrompts.length] : question;
    const latestBon = [...messages].reverse().find(message => message.from === "bon");
    const currentDrafts = refinementDrafts ?? (latestBon?.drafts?.length ? latestDrafts() : []);
    const questRequest = (/\b(?:quests?|challenges?)\b/i.test(effectiveQuestion) && /\b(?:generate|create|draft|regenerate|refine|increase|decrease|adjust|change|make|read|reading|replace)\b/i.test(effectiveQuestion)) || Boolean(currentDrafts.length && /\b(?:regenerate|alternative|refine|increase|decrease|adjust|change|make it|same difficulty|replace|different|distinct)\b/i.test(effectiveQuestion));
    const prior: ChatHistory = options?.retry?.history ?? messages.filter(message => !message.private && !message.retry).slice(-8)
      .map(message => ({ role: message.from === "admin" ? "user" : "assistant", content: message.text }));
    jumpToLatest();
    if (options?.retry) setMessages(current => current.filter(message => message.id !== options.retry?.id));
    if (!options?.hideAdminMessage && !options?.retry)
      setMessages(current => [...current, { id: Date.now(), from: "admin", text: effectiveQuestion }]);
    if (!options?.retry) setDraft("");
    setBusy(true);
    try {
      const { data: sessionData } = await database().auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Librarian sign-in is required.");
      const response = await fetch(questRequest ? "/api/quest-suggestion" : "/api/admin-bon-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(questRequest ? { prompt:effectiveQuestion,existingDrafts:currentDrafts } : { message: effectiveQuestion, history: prior, plans: plansRef.current }),
      });
      const payload = await response.json().catch(() => ({ error: "BON returned an unreadable response. Please retry shortly." })) as { plan?: ConversationPlan; private?: boolean; message?: string; presentation?: AnalyticsPresentation; drafts?: QuestDraft[]; source?: "ai"|"template"; widgets?: unknown; error?: string; suggestions?: string[]; period?: { label: string }; refreshedAt?: string };
      if (!response.ok || !payload.message) throw new Error(payload.error || "BON could not answer right now.");
      if (payload.plan) plansRef.current = [...plansRef.current, payload.plan].slice(-3);
      setFollowUpSuggestions(Array.isArray(payload.suggestions) ? payload.suggestions.filter(item => typeof item === "string" && item.length <= 100).slice(0, 3) : []);
      const widgets = Array.isArray(payload.widgets) ? payload.widgets.filter(isAdminBonWidget).slice(0, 3) : undefined;
      append({ id: Date.now() + 1, from: "bon", text: payload.message, private: payload.private, presentation: payload.presentation, evidence: payload.period && payload.refreshedAt ? `${payload.period.label} | Refreshed ${new Date(payload.refreshedAt).toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" })} PHT` : undefined, drafts:payload.drafts?.map(item=>({...item,selected:true,status:"draft"})), source:payload.source, widgets });
    } catch (cause) {
      append({ id: Date.now() + 1, from: "bon", text: friendlyAdminBonError(cause), retry: { question: effectiveQuestion, drafts: currentDrafts, history: prior } });
    } finally { setBusy(false); requestLockRef.current = false; }
  }

  function submit(event: FormEvent) { event.preventDefault(); if (draft.trim() && !busy) void answer(draft.trim()); }

  useEffect(() => { const openQuest = () => { const prompt=questStarters[starterIndex.current++%questStarters.length]; setOpen(true); window.setTimeout(()=>void answer(prompt,undefined,{hideAdminMessage:true}),0); }; window.addEventListener("open-bon-quest",openQuest); return()=>window.removeEventListener("open-bon-quest",openQuest); });

  useEffect(() => {
    if (!dragging || pos === null) return;
    const clamp = (value: number, max: number) => Math.min(Math.max(value, MARGIN), max);
    const onMove = (event: PointerEvent) => {
      const { startX, startY, baseX, baseY } = dragState.current;
      if (Math.abs(event.clientX - startX) + Math.abs(event.clientY - startY) > 6) dragState.current.moved = true;
      setPos({ x: clamp(baseX + event.clientX - startX, window.innerWidth - BUTTON - MARGIN), y: clamp(baseY + event.clientY - startY, window.innerHeight - BUTTON - MARGIN) });
    };
    const onUp = () => {
      setDragging(false);
      setPos(current => current ? {
        x: current.x + BUTTON / 2 < window.innerWidth / 2 ? MARGIN : window.innerWidth - BUTTON - MARGIN,
        y: Math.min(Math.max(current.y, MARGIN), window.innerHeight - BUTTON - MARGIN),
      } : current);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); window.removeEventListener("pointercancel", onUp); };
  }, [dragging, pos]);

  function startDrag(event: React.PointerEvent) {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    const next = { x: rect.left, y: rect.top };
    if (!pos) setPos(next);
    dragState.current = { startX: event.clientX, startY: event.clientY, baseX: next.x, baseY: next.y, moved: false };
    setDragging(true);
  }

  useEffect(() => {
    const onResize = () => setPos(current => current ? {
      x: current.x + BUTTON / 2 < window.innerWidth / 2 ? MARGIN : window.innerWidth - BUTTON - MARGIN,
      y: Math.min(Math.max(current.y, MARGIN), window.innerHeight - BUTTON - MARGIN),
    } : current);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  function toggle(event: React.MouseEvent) { if (event.detail === 0 || !dragState.current.moved) setOpen(value => !value); }
  const anchoredLeft = pos ? pos.x + BUTTON / 2 < window.innerWidth / 2 : false;
  const hasQuestDrafts = messages.some(message => message.drafts?.length);

  function handleDialogKeys(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
    if (!mobile || event.key !== "Tab") return;
    const controls = [...event.currentTarget.querySelectorAll<HTMLElement>(
      'button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex="0"]',
    )].filter(control => control.getClientRects().length > 0);
    const first = controls[0];
    const last = controls.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && (document.activeElement === first || document.activeElement === event.currentTarget)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return <>
    {open && createPortal(
      <section ref={panelRef} className={`bon-chat ${anchoredLeft ? "bon-chat-left" : ""} ${expanded ? "bon-chat-expanded" : ""}`}
        role="dialog" aria-modal={mobile || undefined} aria-labelledby="bon-chat-title" tabIndex={-1} onKeyDown={handleDialogKeys}>
        <header className="bon-chat-header">
          <img src="/ai-mascot.png" alt="" width={42} height={42} className="h-[42px] w-[42px] shrink-0 rounded-xl bg-[#f2dfb6] object-contain" />
          <div className="min-w-0 flex-1">
            <h2 id="bon-chat-title" className="text-[15px] font-bold leading-tight text-[#fff9ef]">BON Analytics</h2>
            <p className="mt-0.5 text-xs leading-tight text-[#f0d6b7]">Library assistant</p>
          </div>
          {messages.length > 0 && <button type="button" className="bon-chat-header-action" aria-label="New conversation" title="New conversation" disabled={busy}
            onClick={() => { plansRef.current = []; setMessages([]); setFollowUpSuggestions([]); setDraft(""); jumpToLatest(); }}><Plus size={19}/></button>}
          <button type="button" className="bon-chat-header-action bon-chat-expand" aria-label={expanded ? "Restore panel size" : "Expand chat"} title={expanded ? "Restore panel size" : "Expand chat"} onClick={() => setExpanded(value => !value)}>
            {expanded ? <Minimize2 size={17}/> : <Maximize2 size={17}/>}
          </button>
          <button type="button" className="bon-chat-header-action" aria-label="Close chat" title="Close chat" onClick={() => setOpen(false)}><X size={20}/></button>
        </header>
        <div className="relative min-h-0 min-w-0 flex-1">
          <div ref={logRef} onScroll={trackScroll} role="log" aria-label="Conversation" className="bon-chat-log h-full">
            <div ref={messageContentRef} className="space-y-4">
              {!messages.length && !busy && <div className="bon-chat-welcome">
                <span className="inline-grid h-12 w-12 place-items-center rounded-full bg-[#efdfc4] text-[#80552e]"><BarChart3 size={23}/></span>
                <h3 className="mt-3 font-serif text-2xl font-bold">Hello, librarian!</h3>
                <p className="mt-1 text-sm text-[#735540]">What would you like to explore today?</p>
                <div className="mt-5 grid gap-2 text-left">
                  {starters.map(({ label, prompt }) => <button key={label} type="button" onClick={() => void answer(prompt)}
                    className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-[#dec7aa] bg-white px-3.5 py-2 text-sm font-medium hover:bg-[#fff4e4]">
                    {label}<ChevronRight size={16} className="shrink-0 text-[#80552e]"/>
                  </button>)}
                </div>
              </div>}
              {messages.map(message => <div key={message.id} data-message-id={message.id} className={message.from === "admin" ? "ml-auto w-fit max-w-[88%]" : "min-w-0 max-w-full"}><div className={`w-fit max-w-full rounded-2xl px-3.5 py-2.5 leading-relaxed ${message.from === "bon" ? "border border-[#eadfd3] bg-white text-[#59351e]" : "ml-auto rounded-br-md bg-[#efdfc4] text-[#59351e]"}`}><AnalyticsMarkdown text={message.text}/></div>{message.presentation && <AnalyticsAnswer value={message.presentation}/ >}{message.evidence && <small className="mt-1 block text-[10px] text-[#8d735e]">{message.evidence}</small>}{message.from === "bon" && message.widgets?.length ? <AdminBonWidgets widgets={message.widgets}/> : null}{message.drafts?.length ? <div className="mt-2 space-y-2">{message.drafts.map((item,index)=><article key={`${message.id}-${index}`} className={`rounded-xl border p-3 ${item.status==="approved"?"border-emerald-300 bg-emerald-50":item.status==="discarded"?"hidden":"border-[#dfc49d] bg-white"}`}><div className="flex items-start gap-2"><input type="checkbox" checked={Boolean(item.selected)} onChange={event=>updateCard(message.id,index,{selected:event.target.checked})} aria-label={`Select ${item.title}`}/><div className="min-w-0 flex-1">{item.editing?<div className="space-y-2"><label className="block"><span className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-[#59351e]">Quest title</span><input value={item.title} onChange={event=>updateCard(message.id,index,{title:event.target.value})} className="w-full rounded border p-2 font-bold"/></label><label className="block"><span className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-[#59351e]">Quest description</span><textarea value={item.description} onChange={event=>updateCard(message.id,index,{description:event.target.value})} className="w-full rounded border p-2"/></label><div className="grid grid-cols-2 gap-2"><label><span className="mb-1 block text-[9px] font-bold uppercase text-[#71543d]">Difficulty</span><select value={item.difficulty} onChange={event=>updateCard(message.id,index,{difficulty:event.target.value as QuestDraft["difficulty"]})} className="w-full rounded border p-2"><option>Easy</option><option>Medium</option><option>Hard</option></select></label><label><span className="mb-1 block text-[9px] font-bold uppercase text-[#71543d]">Books required</span><input value={item.targetValue} type="number" min="1" onChange={event=>updateCard(message.id,index,{targetValue:Number(event.target.value)})} className="w-full min-w-0 rounded border p-2"/></label><label><span className="mb-1 block text-[9px] font-bold uppercase text-[#71543d]">Reward points</span><input value={item.points} type="number" min="1" onChange={event=>updateCard(message.id,index,{points:Number(event.target.value)})} className="w-full min-w-0 rounded border p-2"/></label><label><span className="mb-1 block text-[9px] font-bold uppercase text-[#71543d]">Time limit (days)</span><input value={item.timeLimitDays} type="number" min="1" onChange={event=>updateCard(message.id,index,{timeLimitDays:Number(event.target.value)})} className="w-full min-w-0 rounded border p-2"/></label></div><label className="block"><span className="mb-1 block text-[9px] font-bold uppercase text-[#71543d]">Genre</span><input value={item.targetGenre} onChange={event=>updateCard(message.id,index,{targetGenre:event.target.value})} placeholder="Leave blank for any genre" className="w-full rounded border p-2"/></label></div>:<><b className="block text-[#59351e]">{item.title}</b><span className="text-[10px] font-bold uppercase text-[#a65b1e]">{item.difficulty} | {item.targetValue} books | {item.points} points | {item.timeLimitDays} days</span><p className="mt-1 text-xs leading-4 text-[#71543d]">{item.description}</p><p className="mt-1 text-[10px] text-emerald-700">{item.rationale}</p></>}</div></div><div className="mt-2 flex flex-wrap gap-1"><button disabled={busy || item.status !== "draft"} onClick={()=>void approveCards(message.id,[index])} className="rounded bg-[#a83d12] px-2 py-1 text-[10px] font-bold text-white"><Check size={11} className="inline"/> Approve</button><button onClick={()=>{updateCard(message.id,index,{editing:!item.editing});}} className="rounded border px-2 py-1 text-[10px]"><Edit3 size={11} className="inline"/> Edit manually</button><button onClick={()=>{inputRef.current?.focus();setDraft(`Refine \"${item.title}\": `);}} className="rounded border px-2 py-1 text-[10px]">Refine</button><button onClick={()=>void answer(`Regenerate an alternative to \"${item.title}\" with the same difficulty.`,[item])} className="rounded border px-2 py-1 text-[10px]"><RefreshCw size={11} className="inline"/> Regenerate</button><button onClick={()=>updateCard(message.id,index,{status:"discarded",selected:false})} className="rounded border px-2 py-1 text-[10px] text-rose-700"><Trash2 size={11} className="inline"/> Discard</button></div></article>)}{message.drafts.some(item=>item.status==="draft")&&<button disabled={busy || !message.drafts.some(item => item.selected && item.status === "draft")} onClick={()=>void approveCards(message.id,message.drafts!.map((item,index)=>item.selected&&item.status==="draft"?index:-1).filter(index=>index>=0))} className="w-full rounded-lg bg-[#59351e] px-3 py-2 text-xs font-bold text-white">Approve selected</button>}</div>:null}{message.ranking ? <AdminRankingPanel mode={message.ranking} books={rankedBooks[message.ranking]} shown={message.rankingShown ?? 5} setShown={value => setMessages(current => current.map(item => item.id === message.id ? { ...item, rankingShown: value } : item))} onOpenAnalytics={onOpenAnalytics} /> : null}{message.retry ? <button type="button" disabled={busy} className="bon-chat-action mt-1 rounded-lg px-2 text-sm font-semibold" onClick={() => void answer(message.retry!.question, message.retry!.drafts, { retry: { id: message.id, history: message.retry!.history } })}><RefreshCw size={14}/> Retry</button> : message.from === "bon" && <button type="button" className="bon-chat-action mt-1 rounded-lg px-2 text-[#73523a]" aria-label={copied === message.id ? "Response copied" : "Copy response"} title={copied === message.id ? "Copied" : "Copy response"} onClick={() => void copyResponse(message)}>{copied === message.id ? <Check size={15}/> : <Clipboard size={15}/>}</button>}</div>)}
              {busy && <p role="status" className="flex w-fit max-w-full items-center gap-2 rounded-xl border border-[#eadfd3] bg-white px-3 py-2 text-sm"><LoaderCircle className="shrink-0 animate-spin" size={16}/> Analyzing library data?</p>}
              {!busy && messages.length > 0 && (followUpSuggestions.length > 0 || hasQuestDrafts) && <div className="flex flex-wrap gap-2">
                {followUpSuggestions.map(suggestion => <button key={suggestion} type="button" onClick={() => void answer(suggestion)} className="bon-chat-action max-w-full rounded-full border border-[#dec7aa] bg-white px-3 py-1.5 text-sm text-[#67462e] hover:bg-[#fff4e4]">{suggestion}</button>)}
                {hasQuestDrafts && <button type="button" onClick={() => inputRef.current?.focus()} className="bon-chat-action rounded-full border border-[#dec7aa] bg-white px-3 py-1.5 text-sm text-[#67462e] hover:bg-[#fff4e4]">Write a quest prompt</button>}
              </div>}
            </div>
          </div>
          {!atBottom && <button type="button" onClick={jumpToLatest} className="absolute bottom-2 right-4 grid h-11 w-11 place-items-center rounded-full border border-[#dfc49d] bg-white text-[#59351e] shadow-md" aria-label="Jump to latest message" title="Jump to latest message"><ArrowDown size={18}/></button>}
        </div>
        <form onSubmit={submit} className="bon-chat-composer">
          <div className="flex min-w-0 items-end gap-2 rounded-xl border border-[#d6bba0] bg-white px-1.5 py-1.5 focus-within:ring-2 focus-within:ring-[#a87542]/40">
            <textarea rows={1} ref={inputRef} aria-label="Message BON" value={draft} onChange={event => setDraft(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  submit(event);
                }
              }}
              maxLength={500} placeholder={hasQuestDrafts ? "Ask about your quests?" : "Ask BON about your library?"} className="bon-chat-input"/>
            <button type="submit" disabled={busy || !draft.trim()} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-[#70492f] text-white transition-colors hover:bg-[#59351e] disabled:opacity-50" aria-label="Send message"><ArrowUp size={21}/></button>
          </div>
        </form>
      </section>, document.body)}
    <div ref={wrapRef} hidden={open} style={pos ? { left: pos.x, top: pos.y, right: "auto", bottom: "auto", width: BUTTON } : undefined}
      className={`assistive-wrap fixed bottom-5 right-5 z-50 ${dragging ? "is-dragging" : ""} `}>
    <button ref={launcherRef} onClick={toggle} onPointerDown={startDrag} aria-label={open ? "Close BON chat" : "Open BON chat"} className="assistive-button" aria-expanded={open}>
      <span className="assistive-ring" aria-hidden="true"/><img src="/ai-mascot.png" alt="" draggable={false} className="assistive-avatar"/><span className="assistive-badge" aria-hidden="true"><MessageCircle size={11}/></span>
    </button>
    </div>
  </>;
}

function AdminRankingPanel({ mode, books, shown, setShown, onOpenAnalytics }: { mode: RankingMode; books: RankedBook[]; shown: number; setShown: (value: number) => void; onOpenAnalytics?: () => void }) {
  const visible = books.slice(0, shown);
  const max = Math.max(1, ...books.map(book => book.sessions));
  const title = mode === "most" ? "Most-used books" : "Least-used books";
  const remaining = Math.max(0, books.length - shown);
  return <section onPointerDown={event => event.stopPropagation()} className="mt-2 rounded-2xl border border-[#eadfd3] bg-[#fffaf3] p-4 text-[#59351e] shadow-sm" aria-label={title}>
    <div className="flex items-start justify-between gap-3"><div><h2 className="font-serif text-xl font-semibold">{title}</h2><p className="mt-1 text-xs text-[#8d735e]">{mode === "most" ? "Highest reading activity first" : "Lowest reading activity first"} | current recorded activity</p></div><span className="rounded-full bg-[#f3e6d2] px-2 py-1 text-[10px] font-bold uppercase tracking-wider">{books.length} titles</span></div>
    <div className="mt-4 space-y-3">{visible.map((book, index) => <div key={book.id}><div className="flex items-center gap-2 text-sm"><b className="w-5 text-[#8d735e]">{index + 1}.</b><span className="min-w-0 flex-1 truncate font-semibold">{book.title}</span><span className="shrink-0 text-xs text-[#71543d]">{book.sessions} {book.sessions === 1 ? "session" : "sessions"}</span></div><div className="ml-7 mt-1 h-2 overflow-hidden rounded-full bg-[#eadfce]"><span className="block h-full rounded-full bg-[#b88945]" style={{ width: `${book.sessions ? Math.max(3, (book.sessions / max) * 100) : 0}%` }} /></div>{mode === "least" && !book.hasCopies ? <span className="ml-7 mt-1 block text-[10px] text-[#a65b1e]">No physical copies recorded</span> : null}</div>)}</div>
    <div className="mt-4 border-t border-[#dfc49d] pt-3 text-center"><p className="text-xs text-[#71543d]">Showing {visible.length} of {books.length} titles.</p>{remaining > 0 ? <button type="button" onClick={() => setShown(Math.min(books.length, shown + 5))} className="mt-2 w-full rounded-xl border border-[#d6b58f] bg-white px-3 py-2 text-xs font-bold text-[#804916] hover:bg-[#fff2df]">View more books</button> : null}<button type="button" onClick={onOpenAnalytics} className="mt-2 w-full rounded-xl bg-[#59351e] px-3 py-2 text-xs font-bold text-white hover:bg-[#7a4928]">View full analytics</button></div>
  </section>;
}
