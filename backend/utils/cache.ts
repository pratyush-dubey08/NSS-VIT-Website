interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const store = new Map<string, CacheEntry<any>>();
const inFlight = new Map<string, Promise<any>>();
const MAX_CACHE_ENTRIES = 500;

/**
 * Singleflight TTL in-memory cache.
 * Coalesces concurrent cache-miss requests for the same key into a single DB query.
 */
export async function getOrFetch<T>(
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>
): Promise<T> {
  const now = Date.now();
  const cached = store.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.value as T;
  }

  const pending = inFlight.get(key);
  if (pending) {
    return pending as Promise<T>;
  }

  const promise = (async () => {
    try {
      const value = await fetcher();
      if (store.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = store.keys().next().value;
        if (oldestKey) store.delete(oldestKey);
      }
      store.set(key, { value, expiresAt: Date.now() + ttlMs });
      return value;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, promise);
  return promise;
}

/**
 * Invalidate all cache entries whose key starts with any of the provided prefixes.
 */
export function invalidateCache(...prefixes: string[]): void {
  for (const key of store.keys()) {
    if (prefixes.some((p) => key === p || key.startsWith(p))) {
      store.delete(key);
    }
  }
}
