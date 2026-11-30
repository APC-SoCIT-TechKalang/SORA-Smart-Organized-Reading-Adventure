// Per-instance controls; shared providers still enforce their own global quotas.
const cache = new Map<string, { response: Response; expires: number }>();
const pending = new Map<string, Promise<Response>>();
const cooldown = new Map<string, number>();
const nextSlot = new Map<string, number>();
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export async function catalogProviderFetch(url: string | URL, init: RequestInit & { next?: { revalidate: number } } = {}): Promise<Response> {
  const address = String(url), host = new URL(address).hostname;
  const key = `${init.method || "GET"}:${address}:${typeof init.body === "string" ? init.body : ""}`;
  const now = Date.now();
  for (const [id, entry] of cache) if (entry.expires <= now) cache.delete(id);
  const hit = cache.get(key);
  if (hit) return hit.response.clone();
  if ((cooldown.get(host) ?? 0) > now) return new Response(null, { status: 429 });
  const active = pending.get(key);
  if (active) return (await active).clone();
  const request = (async () => {
    const slot = Math.max(Date.now(), nextSlot.get(host) ?? 0);
    nextSlot.set(host, slot + (/jikan|anilist/.test(host) ? 1000 : host.includes('openlibrary') ? 350 : 200));
    await pause(Math.max(0, slot - Date.now()));
    for (let attempt = 0; ; attempt++) {
      const { next: _next, ...options } = init;
      void _next;
      const response = await fetch(address, { ...options, cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (response.status === 429) {
        const retry = response.headers.get('retry-after');
        const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : 60;
        cooldown.set(host, Date.now() + Math.min(300, Math.max(10, seconds)) * 1000);
      }
      if (attempt === 0 && [502, 503, 504].includes(response.status)) {
        await response.body?.cancel(); await pause(400); continue;
      }
      if (response.ok) {
        if (cache.size >= 500) cache.delete(cache.keys().next().value as string);
        cache.set(key, { response: response.clone(), expires: Date.now() + 3600000 });
      } else if (response.status === 404) cache.set(key, { response: response.clone(), expires: Date.now() + 60000 });
      return response;
    }
  })();
  pending.set(key, request);
  try { return (await request).clone(); } finally { pending.delete(key); }
}
