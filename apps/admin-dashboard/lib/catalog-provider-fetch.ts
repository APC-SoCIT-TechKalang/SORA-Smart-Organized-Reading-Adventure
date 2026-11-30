import { recordCatalogCall } from './catalog-lookup-metrics.ts';
import { retryAfterMs } from './catalog-retry.ts';

const cache = new Map<string, { response: Response; expires: number }>();
const pending = new Map<string, Promise<Response>>();
const providers = new Map<string, { tail: Promise<void>; nextSlot: number; blockedUntil: number }>();
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const transientStatuses = new Set([429, 500, 502, 503, 504]);
const maxRetries = 2;

// Limits apply per runtime instance. The provider's own quota is authoritative.
export async function catalogProviderFetch(url: string | URL, init: RequestInit & {
  next?: { revalidate: number }; timeoutMs?: number; cacheResponse?: boolean;
} = {}): Promise<Response> {
  const address = String(url);
  const host = new URL(address).hostname;
  const key = JSON.stringify([init.method ?? "GET", address, init.body ?? "", [...new Headers(init.headers)].sort(), init.redirect]);
  const now = Date.now();
  for (const [id, entry] of cache) if (entry.expires <= now) cache.delete(id);
  const hit = cache.get(key);
  if (hit) return hit.response.clone();
  const active = pending.get(key);
  if (active) return (await active).clone();

  const provider = providers.get(host) ?? { tail: Promise.resolve(), nextSlot: 0, blockedUntil: 0 };
  providers.set(host, provider);
  const request = provider.tail.then(async () => {
    const { next: _next, timeoutMs = 4_000, cacheResponse = true, ...options } = init;
    const spacing = host === 'www.viz.com' ? 2000 : /jikan|anilist|ndlsearch/.test(host) ? 1000
      : host === "openlibrary.org" ? (process.env.CATALOG_PROVIDER_CONTACT?.trim() ? 500 : 1000) : 200;
    const deadline = now + 12_000;
    for (let attempt = 0; ; attempt++) {
      const backoff = 250 * 2 ** attempt + Math.random() * 100;
      const slot = Math.max(Date.now(), provider.nextSlot, provider.blockedUntil);
      if (slot > deadline || provider.blockedUntil - Date.now() > 2_000) {
        const throttled = provider.blockedUntil > Date.now();
        console.info("Catalog provider request skipped", { host, reason: throttled ? "retry-after" : "queue deadline" });
        return new Response(null, { status: throttled ? 429 : 503,
          headers: throttled ? { 'Retry-After': String(Math.max(1, Math.ceil((provider.blockedUntil - Date.now()) / 1000))) } : undefined });
      }
      await pause(slot - Date.now());
      const remaining = deadline - Date.now();
      if (remaining <= 0) return new Response(null, { status: 503 });
      provider.nextSlot = Date.now() + spacing;
      let response: Response;
      try {
        const timeout = AbortSignal.timeout(Math.min(timeoutMs, remaining));
        const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
        recordCatalogCall(host);
        response = await fetch(address, { ...options, cache: "no-store", signal });
      } catch {
        if (options.signal?.aborted) throw options.signal.reason;
        console.info("Catalog upstream transport failure", { host, attempt: attempt + 1 });
        if (attempt >= maxRetries || Date.now() + backoff >= deadline) return new Response(null, { status: 503 });
        await pause(backoff);
        continue;
      }
      const retryAfter = retryAfterMs(response.headers.get("retry-after"));
      if (transientStatuses.has(response.status)) {
        console.info("Catalog upstream HTTP response", { host, status: response.status, attempt: attempt + 1, retryAfterMs: retryAfter });
      }
      // A daily quota cannot recover through burst retries. Probe again later
      // without delaying independent hosts or assuming a quota reset time.
      const dailyQuota = response.status === 429 && host === 'www.googleapis.com' &&
        /queries per day|dailyLimitExceeded/i.test(await response.clone().text().catch(() => ''));
      const delay = Math.max(backoff, retryAfter ?? (response.status === 429 ? 30_000 : 0), dailyQuota ? 900_000 : 0);
      if (response.status === 429) provider.blockedUntil = Date.now() + delay;
      if (transientStatuses.has(response.status) && attempt < maxRetries && delay <= 2_000 && Date.now() + delay < deadline) {
        // Do not await cancellation of a body that may share an upstream stream.
        void response.body?.cancel().catch(() => {});
        await pause(delay);
        continue;
      }
      if (cacheResponse && (response.ok || response.status === 404)) {
        if (cache.size >= 500) cache.delete(cache.keys().next().value!);
        cache.set(key, { response: response.clone(), expires: Date.now() + (response.ok ? 3_600_000 : 60_000) });
      }
      if (response.status === 429) {
        // Normalize even absent/date-based upstream headers for the route and queue.
        const headers = new Headers(response.headers);
        headers.set('Retry-After', String(Math.max(1, Math.ceil((provider.blockedUntil - Date.now()) / 1000))));
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
      }
      return response;
    }
  });
  provider.tail = request.then(() => {}, () => {});
  pending.set(key, request);
  try { return (await request).clone(); }
  finally { pending.delete(key); }
}
