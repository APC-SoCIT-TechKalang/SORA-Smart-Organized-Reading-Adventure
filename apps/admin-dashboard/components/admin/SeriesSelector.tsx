"use client";

import { useEffect, useId, useState } from "react";
import { database } from "../../lib/supabase";

type Series = { series_name: string | null; book_type: string | null };

export function SeriesSelector({ value, bookType, onChange, className, disabled = false }: {
  value: string; bookType: string; onChange: (value: string) => void; className: string; disabled?: boolean;
}) {
  const id = useId();
  const [names, setNames] = useState<string[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    void (async () => {
      const found = new Set<string>();
      for (let offset = 0; offset < 10000; offset += 500) {
        const { data, error: queryError } = await database().schema("sora_v2").from("books")
          .select("series_name,book_type").not("series_name", "is", null)
          .range(offset, offset + 499);
        if (!active) return;
        if (queryError) { setError(true); return; }
        for (const row of (data ?? []) as Series[]) {
          if (row.series_name?.trim() && row.book_type?.toLowerCase() === bookType.toLowerCase()) found.add(row.series_name.trim());
        }
        if (!data || data.length < 500) break;
      }
      if (active) { setNames([...found].sort((a, b) => a.localeCompare(b))); setError(false); }
    })();
    return () => { active = false; };
  }, [bookType]);
  const exact = names.some(name => name.toLocaleLowerCase() === value.trim().toLocaleLowerCase());
  return <span className="block min-w-0">
    <input list={id} value={value} disabled={disabled} onChange={event => onChange(event.target.value)} className={className} placeholder="Search or enter a series" autoComplete="off" />
    <datalist id={id}>{names.map(name => <option key={name} value={name} />)}</datalist>
    {!disabled && value.trim() && names.length > 0 && !exact && <small className="mt-1 block text-[10px] font-normal normal-case tracking-normal text-[#9b5829]">New series name. Check existing series before saving.</small>}
    {!disabled && error && <small className="mt-1 block text-[10px] font-normal normal-case tracking-normal text-[#9b5829]">Series suggestions are unavailable. You can still enter a verified name.</small>}
  </span>;
}
