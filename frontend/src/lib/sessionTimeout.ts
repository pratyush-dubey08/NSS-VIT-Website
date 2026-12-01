export const LAST_ACTIVITY_KEY = 'nss_last_activity';
export const SESSION_TIMEOUT_KEY = 'nss_session_timeout_minutes';
export const DEFAULT_SESSION_TIMEOUT_MINUTES = 15;
export const WARNING_BEFORE_LOGOUT_MS = 60 * 1000;

export const ALLOWED_TIMEOUT_OPTIONS = [5, 10, 15, 30, 60];

export function getSessionTimeoutMinutes(): number {
  if (typeof window === 'undefined') return DEFAULT_SESSION_TIMEOUT_MINUTES;
  try {
    const raw = localStorage.getItem(SESSION_TIMEOUT_KEY);
    if (!raw) return DEFAULT_SESSION_TIMEOUT_MINUTES;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 240) {
      return DEFAULT_SESSION_TIMEOUT_MINUTES;
    }
    return parsed;
  } catch {
    return DEFAULT_SESSION_TIMEOUT_MINUTES;
  }
}

export function setSessionTimeoutMinutes(minutes: number): void {
  if (typeof window === 'undefined') return;
  try {
    const clamped = Math.max(1, Math.min(240, Math.round(minutes)));
    localStorage.setItem(SESSION_TIMEOUT_KEY, String(clamped));
    window.dispatchEvent(new Event('nss-session-timeout-updated'));
  } catch {
    // Ignore storage quota errors
  }
}

export function getSessionTimeoutMs(): number {
  return getSessionTimeoutMinutes() * 60 * 1000;
}

export function getLastActivity(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LAST_ACTIVITY_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function touchLastActivity(now = Date.now()): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
  } catch {
    // Ignore storage errors
  }
}

export function clearLastActivity(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(LAST_ACTIVITY_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function isSessionExpired(now = Date.now()): boolean {
  const last = getLastActivity();
  if (!last) return false;
  return now - last >= getSessionTimeoutMs();
}
