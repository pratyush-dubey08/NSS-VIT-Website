import axios from 'axios';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 60000, // 60s timeout for Render cold starts
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const token = sessionStorage.getItem('token') || localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }

  // Remove Content-Type for FormData so browser automatically creates multipart/form-data boundary
  if (config.data instanceof FormData) {
    delete config.headers['Content-Type'];
  }

  return config;
});

// ~30s total retry window with random jitter to prevent 250-user thundering herd on Render wake-up
const RETRY_DELAYS_MS = [2000, 4000, 6000, 8000, 10000];

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config;
    if (!config || !config.method) {
      return Promise.reject(error);
    }

    const method = config.method.toLowerCase();
    const url = String(config.url || '');
    const isIdempotentGet = method === 'get';
    const isWakeupSafePost =
      method === 'post' &&
      (url.includes('/auth/google') ||
        url.includes('/auth/login') ||
        url.includes('/forms/register') ||
        url.includes('/forms/public-register'));

    const status = error.response?.status;
    const isTransientFailure =
      !error.response ||
      error.code === 'ECONNABORTED' ||
      status === 429 ||
      (status >= 500 && status <= 504);

    if (!isTransientFailure) {
      return Promise.reject(error);
    }

    const canRetryPost =
      isWakeupSafePost && (!status || status === 429 || (status >= 502 && status <= 504));
    const maxRetries = isIdempotentGet ? 5 : canRetryPost ? 4 : 0;
    config.__retryCount = config.__retryCount || 0;

    if (config.__retryCount < maxRetries) {
      const baseDelay = RETRY_DELAYS_MS[config.__retryCount] || 8000;
      const jitter = Math.floor(Math.random() * 600);
      config.__retryCount += 1;
      await new Promise((resolve) => setTimeout(resolve, baseDelay + jitter));
      return api(config);
    }

    return Promise.reject(error);
  }
);

let lastWarmupAt = 0;

export function warmUpBackend(): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (now - lastWarmupAt < 60_000) return;
  lastWarmupAt = now;

  const rootUrl = API_BASE_URL.replace(/\/api\/?$/, '') + '/';
  fetch(rootUrl, { method: 'GET', mode: 'cors', cache: 'no-store' }).catch(() => {
    // Silent background warmup
  });
}

/**
 * Fetches public read-only JSON via Vercel CDN edge-cached proxy first (s-maxage=30, SWR=600),
 * falling back seamlessly to direct Render API with cold-start retries if needed.
 */
export async function fetchPublicCached<T = any>(path: string): Promise<T> {
  const cleanPath = path.replace(/^\/+/, '');
  if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 8000);
      const edgeRes = await fetch(`/api/edge/${cleanPath}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      window.clearTimeout(timer);
      if (edgeRes.ok) {
        return (await edgeRes.json()) as T;
      }
    } catch {
      // Fall through to direct API with full 60s cold-start retries
    }
  }

  const { data } = await api.get(`/${cleanPath}`);
  return data as T;
}

export default api;
