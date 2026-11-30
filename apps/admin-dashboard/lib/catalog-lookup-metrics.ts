import { AsyncLocalStorage } from 'node:async_hooks';

const requests = new AsyncLocalStorage<Record<string, number>>();

export function recordCatalogCall(provider: string) {
  const counts = requests.getStore();
  if (counts) counts[provider] = (counts[provider] ?? 0) + 1;
}

export function measureCatalogLookup<T extends Response>(lookup: () => Promise<T>) {
  return requests.run({}, async () => {
    const started = performance.now();
    const response = await lookup();
    console.info('Catalog lookup measurement', {
      status: response.status, latencyMs: Math.round(performance.now() - started), upstreamCalls: requests.getStore(),
    });
    return response;
  });
}
