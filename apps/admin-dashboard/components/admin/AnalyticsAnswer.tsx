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
  const rows = value.books.length ? value.books.map(book => ({ label: book.title, value: book.sessions })) : value.rows?.length ? value.rows : value.metrics.map(metric => ({ label: metric.label, value: metric.value }));
  const maximum = Math.max(1, ...rows.map(row => row.value));
  return <div className="mt-2 space-y-3 text-[#59351e]">
    {value.layout === "table" && !!rows.length && <div tabIndex={0} role="region" aria-label="Analytics table" className="max-w-full overflow-x-auto rounded-xl border border-[#e7d5bc]"><table className="w-full text-left text-xs"><caption className="sr-only">Verified analytics results</caption><thead><tr><th scope="col" className="p-2">Metric or title</th><th scope="col" className="p-2">Value{value.books.length ? " (sessions)" : ""}</th></tr></thead><tbody>{rows.map((row, index) => <tr key={index} className="border-t border-[#e7d5bc]"><th scope="row" className="break-words p-2 font-normal">{row.label}</th><td className="p-2 tabular-nums">{row.value.toLocaleString()}</td></tr>)}</tbody></table></div>}
    {value.layout === "chart" && !!rows.length && <ol aria-label="Verified analytics chart" className="space-y-2">{rows.map((row, index) => <li key={index} className="text-xs"><div className="flex justify-between gap-2"><span>{row.label}</span><b>{row.value.toLocaleString()}</b></div><div className="mt-1 h-2 rounded bg-[#efdfc5]" aria-hidden="true"><div className="h-full rounded bg-[#a65b1e]" style={{ width: `${row.value / maximum * 100}%` }}/></div></li>)}</ol>}
    {(!value.layout || value.layout === "cards") && <>
    {!!value.metrics.length && <dl className="grid grid-cols-2 gap-2">{value.metrics.map(metric => <div key={metric.label} className="rounded-xl bg-[#f3e6d2] p-2.5"><dt className="text-[10px] text-[#806447]">{metric.label}</dt><dd className="mt-1 text-lg font-semibold">{metric.value.toLocaleString()}</dd></div>)}</dl>}
    {!!value.books.length && <ol className="space-y-2" aria-label="Ranked catalog volumes">{value.books.map((book, index) => <li key={book.id} className="flex gap-3 rounded-xl border border-[#e7d5bc] bg-[#fffaf3] p-3"><Cover url={book.cover} title={book.title}/><div className="min-w-0 flex-1"><span className="text-[9px] font-bold uppercase tracking-wide text-[#a05120]">{index + 1}. {book.badge}</span><h3 className="mt-0.5 break-words text-sm font-semibold">{book.title}</h3><p className="text-[11px] text-[#806447]">{book.author}{book.volume !== null ? ` | Vol. ${book.volume}` : ""}</p><p className="mt-1 text-xs font-semibold">{book.sessions} recorded sessions <span className="font-normal text-[#806447]">| {book.copies} physical copies</span></p>{book.reason && <p className="mt-1 text-[11px] leading-4 text-[#806447]">{book.reason}</p>}</div></li>)}</ol>}
    {!!value.rows?.length && <dl className="space-y-1 text-xs">{value.rows.map((row, index) => <div key={index} className="flex justify-between gap-2 rounded bg-[#f3e6d2] p-2"><dt>{row.label}</dt><dd>{row.value.toLocaleString()}</dd></div>)}</dl>}
    </>}
    {value.interpretation && <div className="text-xs leading-5"><AnalyticsMarkdown text={value.interpretation}/></div>}
    {!!value.actions.length && <section className="rounded-xl border border-[#e7d5bc] bg-[#fffaf3] p-3"><h3 className="mb-2 text-xs font-bold">Suggested next steps</h3><ol className="list-decimal space-y-2 pl-4 text-xs leading-5">{value.actions.map((action, index) => <li key={index}><strong>{action.title}</strong><div><AnalyticsMarkdown text={action.explanation}/></div></li>)}</ol></section>}
    {value.note && <p className="text-[10px] leading-4 text-[#806447]">{value.note}</p>}
  </div>;
}
