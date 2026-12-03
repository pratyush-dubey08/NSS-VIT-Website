import zlib from 'zlib';
import { Request, Response } from 'express';

export interface CacheEntry<T> {
  value: T;
  jsonBuffer: Buffer;
  gzipBuffer: Buffer;
  expiresAt: number;
}

const store = new Map<string, CacheEntry<any>>();
const inFlight = new Map<string, Promise<CacheEntry<any>>>();
const MAX_CACHE_ENTRIES = 500;

function buildEntry<T>(value: T, ttlMs: number): CacheEntry<T> {
  const jsonBuffer = Buffer.from(JSON.stringify(value));
  const gzipBuffer = zlib.gzipSync(jsonBuffer, { level: 6 });
  return {
    value,
    jsonBuffer,
    gzipBuffer,
    expiresAt: Date.now() + ttlMs,
  };
}

/**
 * Singleflight TTL in-memory cache with pre-serialized JSON & pre-gzipped Buffers.
 * Coalesces concurrent cache-miss requests for the same key into a single DB query.
 * Falls back to stale entry if DB transiently errors under heavy load.
 */
export async function getOrFetchEntry<T>(
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>
): Promise<CacheEntry<T>> {
  const now = Date.now();
  const cached = store.get(key);
  if (cached && cached.expiresAt > now) {
    return cached as CacheEntry<T>;
  }

  const pending = inFlight.get(key);
  if (pending) {
    return pending as Promise<CacheEntry<T>>;
  }

  const promise = (async () => {
    try {
      const value = await fetcher();
      if (store.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = store.keys().next().value;
        if (oldestKey) store.delete(oldestKey);
      }
      const entry = buildEntry(value, ttlMs);
      store.set(key, entry);
      return entry;
    } catch (err) {
      // Serve stale cached payload if available during transient DB spike
      if (cached) {
        return cached as CacheEntry<T>;
      }
      throw err;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, promise);
  return promise;
}

export async function getOrFetch<T>(
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>
): Promise<T> {
  const entry = await getOrFetchEntry(key, ttlMs, fetcher);
  return entry.value;
}

/**
 * Sends a cached response directly from pre-serialized / pre-gzipped RAM buffer
 * so 250+ simultaneous requests use ~0% CPU for JSON serialization or compression.
 */
export function sendCachedEntry<T>(
  req: Request,
  res: Response,
  entry: CacheEntry<T>,
  cacheControl = 'public, max-age=15, stale-while-revalidate=60'
): void {
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Vary', 'Accept-Encoding');

  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (acceptEncoding.includes('gzip')) {
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', String(entry.gzipBuffer.length));
    res.status(200).end(entry.gzipBuffer);
    return;
  }

  res.setHeader('Content-Length', String(entry.jsonBuffer.length));
  res.status(200).end(entry.jsonBuffer);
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
