/** Retry-After is either seconds or an HTTP date. Never shorten a provider's cooldown. */
export function retryAfterMs(value: string | null, now = Date.now()): number | undefined {
  if (!value?.trim()) return undefined;
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number.isFinite(Number(text) * 1000) ? Number(text) * 1000 : undefined;
  if (!/[A-Za-z]/.test(text)) return undefined;
  const date = Date.parse(text);
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined;
}

export class CatalogCooldownError extends Error {
  readonly retrySeconds: number;
  constructor(retrySeconds: number) {
    super(`The book information service is still limiting requests. Checks are paused; your queue is kept. Retry after about ${Math.ceil(retrySeconds / 60)} minute(s).`);
    this.name = 'CatalogCooldownError';
    this.retrySeconds = retrySeconds;
  }
}

export class DeferredCatalogLookup extends Error {
  readonly until: number;
  constructor(until: number) {
    super('Waiting for a metadata provider');
    this.until = until;
  }
}

/** Used only for read-only metadata lookups, never registration or inventory writes. */
export async function retryCatalogLookup(request: () => Promise<Response>, options: {
  active?: () => boolean;
  onCooldown?: (seconds: number) => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  deferProvider?: boolean;
  waitUntil?: number;
} = {}): Promise<Response> {
  const sleep = options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const now = options.now ?? Date.now;
  const active = options.active ?? (() => true);
  let waited = 0;
  const checkActive = () => { if (!active()) throw new DOMException('Lookup cancelled', 'AbortError'); };
  const wait = async (until: number, show: boolean) => {
    while (now() < until) {
      checkActive();
      const remaining = until - now();
      if (show) options.onCooldown?.(Math.ceil(remaining / 1000));
      await sleep(Math.min(1000, remaining));
    }
    options.onCooldown?.(0);
  };
  try {
    if (options.waitUntil) {
      const remaining = options.waitUntil - now();
      if (remaining > 120_000) throw new CatalogCooldownError(Math.ceil(remaining / 1000));
      await wait(options.waitUntil, true);
      waited = Math.max(0, remaining);
    }
    for (let attempt = 0; ; attempt++) {
      checkActive();
      const response = await request();
      if (!active()) { void response.body?.cancel().catch(() => {}); checkActive(); }
      if (![429, 502, 503, 504].includes(response.status)) return response;
      const limited = response.status === 429;
      const delay = retryAfterMs(response.headers.get('retry-after'), now()) ?? (limited ? 30_000 * 2 ** attempt : 2_000 * 2 ** attempt);
      if (limited && options.deferProvider && response.headers.get('X-Catalog-Cooldown') === 'provider') {
        void response.body?.cancel().catch(() => {});
        throw new DeferredCatalogLookup(now() + delay);
      }
      // Long quotas and repeated failures need a resumable pause, not an endless loop.
      if (attempt >= 2 || delay > 120_000 || waited + delay > 180_000) {
        if (!limited) return response;
        void response.body?.cancel().catch(() => {});
        throw new CatalogCooldownError(Math.max(1, Math.ceil(delay / 1000)));
      }
      void response.body?.cancel().catch(() => {});
      await wait(now() + delay, limited);
      waited += delay;
    }
  } finally { options.onCooldown?.(0); }
}
