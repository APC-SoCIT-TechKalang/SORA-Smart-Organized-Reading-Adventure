"use client";
import { useState } from "react";
import type { AnalyticsPresentation } from "../../lib/analytics-response";
import { AnalyticsMarkdown } from "./AnalyticsMarkdown";

function Cover({ url, title }: { url: string | null; title: string }) {
  const [failed, setFailed] = useState(false);
  const safe = url && /^https?:\/\//i.test(url);
  return <div className="grid h-20 w-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-[#efdfc5] text-xl text-[#8c663e]">{safe && !failed ? <img src={url} alt={`${title} cover`} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-full w-full object-cover"/> : <span aria-label="No cover">▤</span>}</div>;
}
export function AnalyticsAnswer({ value }: { value: AnalyticsPresentation }) {
  return <div className="mt-2 space-y-3 text-[#59351e]">
    {!!value.metrics.length && <dl className="grid grid-cols-2 gap-2">{value.metrics.map(metric => <div key={metric.label} className="rounded-xl bg-[#f3e6d2] p-2.5"><dt className="text-[10px] text-[#806447]">{metric.label}</dt><dd className="mt-1 text-lg font-semibold">{metric.value.toLocaleString()}</dd></div>)}</dl>}
    {!!value.books.length && <ol className="space-y-2" aria-label="Ranked catalog volumes">{value.books.map((book, index) => <li key={book.id} className="flex gap-3 rounded-xl border border-[#e7d5bc] bg-[#fffaf3] p-3"><Cover url={book.cover} title={book.title}/><div className="min-w-0 flex-1"><span className="text-[9px] font-bold uppercase tracking-wide text-[#a05120]">{index + 1}. {book.badge}</span><h3 className="mt-0.5 break-words text-sm font-semibold">{book.title}</h3><p className="text-[11px] text-[#806447]">{book.author}{book.volume !== null ? ` | Vol. ${book.volume}` : ""}</p><p className="mt-1 text-xs font-semibold">{book.sessions} recorded sessions <span className="font-normal text-[#806447]">| {book.copies} physical copies</span></p>{book.reason && <p className="mt-1 text-[11px] leading-4 text-[#806447]">{book.reason}</p>}</div></li>)}</ol>}
    {value.interpretation && <div className="text-xs leading-5"><AnalyticsMarkdown text={value.interpretation}/></div>}
    {!!value.actions.length && <section className="rounded-xl border border-[#e7d5bc] bg-[#fffaf3] p-3"><h3 className="mb-2 text-xs font-bold">Suggested next steps</h3><ol className="list-decimal space-y-2 pl-4 text-xs leading-5">{value.actions.map((action, index) => <li key={index}><strong>{action.title}</strong><div><AnalyticsMarkdown text={action.explanation}/></div></li>)}</ol></section>}
    {value.note && <p className="text-[10px] leading-4 text-[#806447]">{value.note}</p>}
  </div>;
}
