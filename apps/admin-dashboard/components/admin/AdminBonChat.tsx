"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Check, Edit3, LoaderCircle, MessageCircle, RefreshCw, Send, Trash2, X } from "lucide-react";
import { AnalyticsAnswer } from "./AnalyticsAnswer";
import type { ConversationPlan } from "../../lib/analytics-conversation";
import type { AnalyticsPresentation } from "../../lib/analytics-response";
import { AnalyticsMarkdown } from "./AnalyticsMarkdown";
import { database } from "../../lib/supabase";
import type { DashboardData } from "./dashboard-data";
import { AdminBonWidgets, friendlyAdminBonError, isAdminBonWidget, type AdminBonWidget } from "./AdminBonWidgets";

type ChatData = Pick<DashboardData, "books" | "copies" | "readers" | "memberAccounts" | "visits" | "logs" | "quests" | "enrollments">;
type QuestDraft = { title: string; description: string; requirement: string; difficulty: "Easy" | "Medium" | "Hard"; objectiveType: "BOOKS_READ"; targetValue: number; targetGenre: string; points: number; timeLimitDays: number; rationale: string; selected?: boolean; editing?: boolean; status?: "draft" | "approved" | "discarded" };
type Message = { retry?: string; private?: boolean; id: number; from: "bon" | "admin"; text: string; presentation?: AnalyticsPresentation; evidence?: string; drafts?: QuestDraft[]; source?: "ai" | "template"; ranking?: RankingMode; rankingShown?: number; widgets?: AdminBonWidget[] };
type RankingMode = "most" | "least";
type RankedBook = { id: number; title: string; sessions: number; hasCopies: boolean };

const BUTTON = 62;
const MARGIN = 10;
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
  useEffect(() => {
    if (!open) return;
    const viewport = window.visualViewport;
    const update = () => {
      document.documentElement.style.setProperty("--bon-vh", `${viewport?.height ?? window.innerHeight}px`);
      document.documentElement.style.setProperty("--bon-top", `${viewport?.offsetTop ?? 0}px`);
    };
    update(); viewport?.addEventListener("resize", update); viewport?.addEventListener("scroll", update);
    const previous = document.body.style.overflow;
    if (window.innerWidth <= 640) document.body.style.overflow = "hidden";
    return () => { viewport?.removeEventListener("resize", update); viewport?.removeEventListener("scroll", update); document.body.style.overflow = previous; };
  }, [open]);
  useEffect(() => {
    if (open) void onDataRequested?.();
  }, [open, onDataRequested]);
  const plansRef = useRef<ConversationPlan[]>([]);
  const nearBottomRef = useRef(true);
  const [copyStatus, setCopyStatus] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [followUpSuggestions, setFollowUpSuggestions] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadingMode, setLoadingMode] = useState<"books" | "analytics" | null>(null);
  const [messages, setMessages] = useState<Message[]>([{ id: 1, from: "bon", text: "Hi, librarian! Ask me about Tankobonbon analytics, catalog activity, readers, memberships, sessions, or quests." }]);
  const logRef = useRef<HTMLDivElement>(null);
  const pendingScrollMessageId = useRef<number | null>(null);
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
    if (busy || !indexes.length) return; const message = messages.find(item => item.id === messageId); if (!message?.drafts) return;
    setBusy(true);
    try { for (const index of indexes) await saveQuest(message.drafts[index], true, message.source ?? "ai"); setMessages(current => current.map(item => item.id === messageId ? { ...item, drafts:item.drafts?.map((draft,index)=>indexes.includes(index)?{...draft,status:"approved",selected:false}:draft) } : item)); window.dispatchEvent(new Event("quest-data-changed")); append({ id:Date.now(),from:"bon",text:`Approved ${indexes.length} quest${indexes.length===1?"":"s"} into the level-based quest pool.` }); }
    catch (cause) { append({ id:Date.now(),from:"bon",text:friendlyAdminBonError(cause) }); } finally { setBusy(false); }
  }

  useEffect(() => {
    requestAnimationFrame(() => {
      const log = logRef.current;
      if (!log || !nearBottomRef.current) return;
      const messageId = pendingScrollMessageId.current;
      if (messageId !== null) {
        const target = log.querySelector<HTMLElement>(`[data-message-id="${messageId}"]`);
        if (target) {
          const top = log.scrollTop + target.getBoundingClientRect().top - log.getBoundingClientRect().top - 8;
          log.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
        }
        pendingScrollMessageId.current = null;
        return;
      }
      log.scrollTop = log.scrollHeight;
    });
  }, [messages.length, busy, open]);

  async function answer(question: string, refinementDrafts?: QuestDraft[], options?: { hideAdminMessage?: boolean }) {
    if (busy || requestLockRef.current) return;
    requestLockRef.current = true;
    nearBottomRef.current = true;
    const isRegeneration = Boolean(refinementDrafts?.length) && /\b(?:regenerate|alternative)\b/i.test(question);
    const effectiveQuestion = isRegeneration ? regenerationPrompts[regenerationIndex.current++ % regenerationPrompts.length] : question;
    const latestBon = [...messages].reverse().find(message => message.from === "bon");
    const currentDrafts = refinementDrafts ?? (latestBon?.drafts?.length ? latestDrafts() : []);
    const questRequest = (/\b(?:quests?|challenges?)\b/i.test(effectiveQuestion) && /\b(?:generate|create|draft|regenerate|refine|increase|decrease|adjust|change|make|read|reading|replace)\b/i.test(effectiveQuestion)) || Boolean(currentDrafts.length && /\b(?:regenerate|alternative|refine|increase|decrease|adjust|change|make it|same difficulty|replace|different|distinct)\b/i.test(effectiveQuestion));
    const prior = messages.filter(message => !message.private && !message.retry).slice(-8).map(message => ({ role: message.from === "admin" ? "user" : "assistant", content: message.text }));
    if (!options?.hideAdminMessage)
      setMessages(current => [...current, { id: Date.now(), from: "admin", text: effectiveQuestion }]);
    setDraft("");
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
      append({ id: Date.now() + 1, from: "bon", text: friendlyAdminBonError(cause) });
    } finally { setBusy(false); requestLockRef.current = false; }
  }

  function submit(event: FormEvent) { event.preventDefault(); if (draft.trim() && !busy) void answer(draft.trim()); }
  const suggestions = followUpSuggestions.length ? followUpSuggestions : ["Today's analytics summary", "Which genre is most read?", "Show the least-used books", "How is quest participation?"];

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
    return () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); };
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

  function toggle() { if (!dragState.current.moved) setOpen(value => !value); }
  const anchoredLeft = pos ? pos.x + BUTTON / 2 < window.innerWidth / 2 : false;
  const panelBelow = pos ? pos.y > window.innerHeight / 2 : true;

  return <div ref={wrapRef} onPointerDown={startDrag} style={pos ? { left: pos.x, top: pos.y, right: "auto", bottom: "auto", width: BUTTON } : undefined} className={`assistive-wrap fixed bottom-5 right-5 z-50 ${dragging ? "is-dragging" : ""} ${panelBelow ? "" : "panel-below"}`}>
    {open && <section className={`${expanded ? "md:!w-[min(850px,calc(100vw-2rem))]" : ""} analytics-panel assistive-panel flex h-[min(680px,calc(100dvh-5rem))] w-[min(560px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-[#e4d4c3] bg-[#fffdf9] shadow-[0_24px_70px_rgba(57,36,20,.25)] [&>div:first-of-type]:min-h-0 [&>form]:shrink-0 [&>header]:shrink-0 ${anchoredLeft ? "assistive-panel-left" : ""}`} onPointerDown={event => event.stopPropagation()} role="dialog" aria-label="Chat with BON">
      <header className="flex items-center gap-3 bg-[#59351e] px-4 py-3.5 text-[#fff9ef]"><div className="insights-message-avatar h-10 w-10 rounded-xl border border-[#f5c822] bg-[#f8eddc]"><img src="/ai-mascot.png" alt="BON" /></div><div className="min-w-0"><b className="block text-sm">BON Analytics</b><small className="block truncate text-[11px] text-[#e8c9ad]">Library data assistant | online</small></div><button onClick={() => setExpanded(value => !value)} aria-label={expanded ? "Compact chat" : "Expand chat"} className="ml-auto hidden rounded p-2 text-xs md:block">{expanded ? "Compact" : "Expand"}</button><details className="relative ml-auto"><summary aria-label="Conversation options" className="cursor-pointer list-none rounded-lg p-2">...</summary><button disabled={busy} onClick={() => { plansRef.current = []; setMessages([{ id: Date.now(), from: "bon", text: "Ready for a new conversation. What would you like to explore?" }]); setFollowUpSuggestions([]); setDraft(""); }} className="absolute right-0 z-10 w-40 rounded-xl border bg-[#fffaf3] p-3 text-xs text-[#59351e]">New conversation</button></details><button className="grid h-8 w-8 shrink-0 place-items-center rounded-lg transition hover:bg-white/10" onClick={() => setOpen(false)} aria-label="Close chat"><X size={18}/></button></header>
      <div ref={logRef} onScroll={() => { const log = logRef.current; if (log) nearBottomRef.current = log.scrollHeight - log.scrollTop - log.clientHeight < 100; }} className="flex-1 space-y-3 overflow-y-auto px-4 py-3.5 text-[13px]">{messages.map(message => <div key={message.id} data-message-id={message.id} className={message.from==="admin"?"ml-auto w-fit max-w-[86%]":"max-w-full"}><div className={`w-fit max-w-full rounded-2xl px-3.5 py-2.5 leading-5 shadow-sm ${message.from === "bon" ? "border border-[#eadfd3] bg-[#fff7eb] text-[#59351e]" : "ml-auto bg-[#a83d12] text-white"}`}><AnalyticsMarkdown text={message.text}/></div>{message.from === "bon" && <button className="mt-1 rounded px-2 py-1 text-[10px] text-[#71543d]" onClick={async () => { try { await navigator.clipboard.writeText([message.text, ...(message.presentation?.books.map(book => book.title + ": " + book.sessions + " sessions") ?? []), ...(message.presentation?.metrics.map(metric => metric.label + ": " + metric.value) ?? []), ...(message.presentation?.rows?.map(row => row.label + ": " + row.value) ?? []), message.presentation?.interpretation, ...(message.presentation?.actions.map(action => action.title + ": " + action.explanation) ?? []), message.presentation?.note, message.evidence].filter(Boolean).join("\n")); setCopyStatus("Response copied"); } catch { setCopyStatus("Copy unavailable. Select the response text to copy it."); } }}>Copy response</button>}{message.retry && <button disabled={busy} onClick={() => void answer(message.retry!, undefined, { hideAdminMessage: true })} className="ml-2 rounded border px-2 py-1 text-xs">Retry</button>}{message.presentation && <AnalyticsAnswer value={message.presentation}/ >}{message.evidence && <small className="mt-1 block text-[10px] text-[#8d735e]">{message.evidence}</small>}{message.from === "bon" && message.widgets?.length ? <AdminBonWidgets widgets={message.widgets}/> : null}{message.drafts?.length ? <div className="mt-2 space-y-2">{message.drafts.map((item,index)=><article key={`${message.id}-${index}`} className={`rounded-xl border p-3 ${item.status==="approved"?"border-emerald-300 bg-emerald-50":item.status==="discarded"?"hidden":"border-[#dfc49d] bg-white"}`}><div className="flex items-start gap-2"><input type="checkbox" checked={Boolean(item.selected)} onChange={event=>updateCard(message.id,index,{selected:event.target.checked})} aria-label={`Select ${item.title}`}/><div className="min-w-0 flex-1">{item.editing?<div className="space-y-2"><label className="block"><span className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-[#59351e]">Quest title</span><input value={item.title} onChange={event=>updateCard(message.id,index,{title:event.target.value})} className="w-full rounded border p-2 font-bold"/></label><label className="block"><span className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-[#59351e]">Quest description</span><textarea value={item.description} onChange={event=>updateCard(message.id,index,{description:event.target.value})} className="w-full rounded border p-2"/></label><div className="grid grid-cols-2 gap-2"><label><span className="mb-1 block text-[9px] font-bold uppercase text-[#71543d]">Difficulty</span><select value={item.difficulty} onChange={event=>updateCard(message.id,index,{difficulty:event.target.value as QuestDraft["difficulty"]})} className="w-full rounded border p-2"><option>Easy</option><option>Medium</option><option>Hard</option></select></label><label><span className="mb-1 block text-[9px] font-bold uppercase text-[#71543d]">Books required</span><input value={item.targetValue} type="number" min="1" onChange={event=>updateCard(message.id,index,{targetValue:Number(event.target.value)})} className="w-full min-w-0 rounded border p-2"/></label><label><span className="mb-1 block text-[9px] font-bold uppercase text-[#71543d]">Reward points</span><input value={item.points} type="number" min="1" onChange={event=>updateCard(message.id,index,{points:Number(event.target.value)})} className="w-full min-w-0 rounded border p-2"/></label><label><span className="mb-1 block text-[9px] font-bold uppercase text-[#71543d]">Time limit (days)</span><input value={item.timeLimitDays} type="number" min="1" onChange={event=>updateCard(message.id,index,{timeLimitDays:Number(event.target.value)})} className="w-full min-w-0 rounded border p-2"/></label></div><label className="block"><span className="mb-1 block text-[9px] font-bold uppercase text-[#71543d]">Genre</span><input value={item.targetGenre} onChange={event=>updateCard(message.id,index,{targetGenre:event.target.value})} placeholder="Leave blank for any genre" className="w-full rounded border p-2"/></label></div>:<><b className="block text-[#59351e]">{item.title}</b><span className="text-[10px] font-bold uppercase text-[#a65b1e]">{item.difficulty} | {item.targetValue} books | {item.points} points | {item.timeLimitDays} days</span><p className="mt-1 text-xs leading-4 text-[#71543d]">{item.description}</p><p className="mt-1 text-[10px] text-emerald-700">{item.rationale}</p></>}</div></div><div className="mt-2 flex flex-wrap gap-1"><button onClick={()=>void approveCards(message.id,[index])} className="rounded bg-[#a83d12] px-2 py-1 text-[10px] font-bold text-white"><Check size={11} className="inline"/> Approve</button><button onClick={()=>{updateCard(message.id,index,{editing:!item.editing});}} className="rounded border px-2 py-1 text-[10px]"><Edit3 size={11} className="inline"/> Edit manually</button><button onClick={()=>{setDraft(`Refine \"${item.title}\": `);}} className="rounded border px-2 py-1 text-[10px]">Refine</button><button onClick={()=>void answer(`Regenerate an alternative to \"${item.title}\" with the same difficulty.`,[item])} className="rounded border px-2 py-1 text-[10px]"><RefreshCw size={11} className="inline"/> Regenerate</button><button onClick={()=>updateCard(message.id,index,{status:"discarded",selected:false})} className="rounded border px-2 py-1 text-[10px] text-rose-700"><Trash2 size={11} className="inline"/> Discard</button></div></article>)}{message.drafts.some(item=>item.status==="draft")&&<button onClick={()=>void approveCards(message.id,message.drafts!.map((item,index)=>item.selected&&item.status==="draft"?index:-1).filter(index=>index>=0))} className="w-full rounded-lg bg-[#59351e] px-3 py-2 text-xs font-bold text-white">Approve selected</button>}</div>:null}{message.ranking ? <AdminRankingPanel mode={message.ranking} books={rankedBooks[message.ranking]} shown={message.rankingShown ?? 5} setShown={value => setMessages(current => current.map(item => item.id === message.id ? { ...item, rankingShown: value } : item))} onOpenAnalytics={onOpenAnalytics} /> : null}</div>)}{busy && <p role="status" className="flex w-fit items-center gap-2 rounded-2xl border border-[#eadfd3] bg-[#fff7eb] px-3.5 py-2.5 leading-5 text-[#59351e]"><LoaderCircle className="animate-spin" size={14}/>{loadingMode === "books" ? "Loading book usage data..." : loadingMode === "analytics" ? "Preparing verified analytics..." : "Analyzing Tankobonbon data..."}</p>}</div>
      {messages.some(message=>message.drafts?.length)&&<div className="border-t border-[#eadfd3] bg-[#fffaf3] px-3 pt-2.5"><button type="button" disabled={busy} onClick={()=>{setDraft("");window.setTimeout(()=>inputRef.current?.focus(),0);}} className="w-full rounded-xl border border-[#a83d12] bg-white px-3 py-2 text-xs font-bold text-[#a83d12] transition hover:bg-[#fff4e8] disabled:opacity-50">Want a different quest? Write your own AI prompt</button></div>}
      <div className="bon-suggestions flex gap-2 overflow-x-auto border-t border-[#eadfd3] bg-[#fffaf3] px-3 py-2.5">{suggestions.map(suggestion => <button key={suggestion} disabled={busy} onClick={() => void answer(suggestion)} className="max-w-[220px] shrink-0 whitespace-normal rounded-full border border-[#d6b58f] bg-white px-3 py-1.5 text-left text-[10px] font-semibold leading-4 text-[#804916] transition hover:bg-[#fff2df] disabled:opacity-50">{suggestion}</button>)}</div>
      <span role="status" className="sr-only">{copyStatus}</span><form onSubmit={submit} className="flex gap-2 border-t border-[#eadfd3] bg-white p-3"><textarea rows={1} aria-label="Message BON" ref={inputRef} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(event); } }} value={draft} onChange={event => { setDraft(event.target.value); event.target.style.height = "auto"; event.target.style.height = `${Math.min(event.target.scrollHeight, 120)}px`; }} maxLength={500} disabled={busy} placeholder={messages.some(message=>message.drafts?.length) ? "Ask BON to refine or create a quest..." : "Ask BON about library analytics..."} className="min-w-0 max-h-[120px] resize-none flex-1 rounded-xl border border-[#e2d5c8] bg-[#fffbf5] px-3 py-2.5 text-[13px] outline-none transition focus:border-[#a83d12] focus:ring-2 focus:ring-[#a83d12]/10 disabled:opacity-60"/><button disabled={busy || !draft.trim()} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#a83d12] text-white transition hover:bg-[#8f320d] disabled:opacity-50" aria-label="Send message"><Send size={16}/></button></form>
    </section>}
    <button onClick={toggle} onPointerDown={startDrag} aria-label={open ? "Close BON chat" : "Open BON chat"} className="assistive-button" aria-expanded={open}>
      <span className="assistive-ring" aria-hidden="true"/><img src="/ai-mascot.png" alt="" draggable={false} className="assistive-avatar"/><span className="assistive-badge" aria-hidden="true"><MessageCircle size={11}/></span>
    </button>
  </div>;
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
