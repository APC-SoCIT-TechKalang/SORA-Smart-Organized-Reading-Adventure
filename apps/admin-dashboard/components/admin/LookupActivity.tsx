"use client";

import { LoaderCircle, ScanLine, Sparkles } from "lucide-react";

/** Shows real lookup activity without inventing provider-by-provider progress. */
export function LookupActivity({ completed, total, ai = true }: { completed?: number; total?: number; ai?: boolean }) {
  const batching = typeof total === "number" && total > 0;
  const progress = batching ? Math.round((Math.min(completed ?? 0, total) / total) * 100) : 0;
  return <div role="status" aria-live="polite" className="mt-3 overflow-hidden rounded-xl border border-[#e5c58e] bg-[#fff4dc] px-3 py-3 text-[#694226] shadow-sm">
    <div className="flex items-center gap-3">
      <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[#d6a557] bg-[#fffcf5] text-[#b24b16]">
        <ScanLine size={19} className="motion-safe:animate-pulse" aria-hidden="true" />
        <Sparkles size={11} className="absolute -right-1 -top-1 text-[#ca8715] motion-safe:animate-bounce" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-xs font-bold"><LoaderCircle size={13} className="motion-safe:animate-spin" aria-hidden="true" />Searching book metadata</p>
        <p className="mt-0.5 text-[11px] leading-4 text-[#85674e]">Checking ISBN sources{ai ? " and refining supported details" : ""}…{batching ? ` ${completed ?? 0} of ${total} complete` : ""}</p>
      </div>
    </div>
    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#ead9b8]" aria-hidden="true">
      <div className={`${batching ? "transition-[width] duration-300" : "w-1/3 motion-safe:animate-pulse"} h-full rounded-full bg-[#b84e17]`} style={batching ? { width: `${progress}%` } : undefined} />
    </div>
  </div>;
}
