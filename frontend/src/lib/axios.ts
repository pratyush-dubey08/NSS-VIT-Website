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

const RETRY_DELAYS_MS = [1500, 3000, 5000, 7000];

// Auto-retry idempotent GET requests and cold-start auth endpoints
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
    const isAuthWakeup =
      method === 'post' && (url.includes('/auth/google') || url.includes('/auth/login'));

    const status = error.response?.status;
    const isTransientFailure =
      !error.response ||
      error.code === 'ECONNABORTED' ||
      status === 429 ||
      (status >= 500 && status <= 504);

    if (!isTransientFailure) {
      return Promise.reject(error);
    }

    const maxRetries = isIdempotentGet ? 4 : isAuthWakeup && (!status || status >= 502) ? 2 : 0;
    config.__retryCount = config.__retryCount || 0;

    if (config.__retryCount < maxRetries) {
      const delay = RETRY_DELAYS_MS[config.__retryCount] || 5000;
      config.__retryCount += 1;
      await new Promise((resolve) => setTimeout(resolve, delay));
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

export default api;
