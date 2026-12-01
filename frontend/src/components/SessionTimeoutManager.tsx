'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Clock, LogOut, ShieldAlert } from 'lucide-react';
import { useAuthStore } from '@/store/useAuthStore';
import {
  LAST_ACTIVITY_KEY,
  WARNING_BEFORE_LOGOUT_MS,
  getLastActivity,
  getSessionTimeoutMs,
  touchLastActivity,
} from '@/lib/sessionTimeout';

export default function SessionTimeoutManager() {
  const { isAuthenticated, logout } = useAuthStore();
  const pathname = usePathname();
  const router = useRouter();

  const [showWarning, setShowWarning] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(60);

  const lastWriteRef = useRef<number>(0);
  const showWarningRef = useRef<boolean>(false);
  const loggingOutRef = useRef<boolean>(false);

  useEffect(() => {
    showWarningRef.current = showWarning;
  }, [showWarning]);

  const performTimeoutLogout = useCallback(() => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    setShowWarning(false);
    logout();

    const isProtectedRoute =
      pathname?.startsWith('/admin') || pathname?.startsWith('/dashboard');
    if (isProtectedRoute) {
      router.replace('/login?reason=timeout');
    } else if (pathname !== '/login') {
      router.push('/login?reason=timeout');
    }
  }, [logout, pathname, router]);

  const handleStaySignedIn = useCallback(() => {
    const now = Date.now();
    lastWriteRef.current = now;
    touchLastActivity(now);
    setShowWarning(false);
  }, []);

  const handleManualLogout = useCallback(() => {
    loggingOutRef.current = true;
    setShowWarning(false);
    logout();
    router.replace('/login');
  }, [logout, router]);

  useEffect(() => {
    if (!isAuthenticated) {
      setShowWarning(false);
      loggingOutRef.current = false;
      return;
    }

    loggingOutRef.current = false;

    // Ensure initial activity timestamp exists
    if (!getLastActivity()) {
      const now = Date.now();
      lastWriteRef.current = now;
      touchLastActivity(now);
    }

    const handleUserActivity = () => {
      // Do not dismiss the warning modal on passive mouse movement once shown
      if (showWarningRef.current) return;
      const now = Date.now();
      if (now - lastWriteRef.current >= 10000) {
        lastWriteRef.current = now;
        touchLastActivity(now);
      }
    };

    const checkSession = () => {
      const now = Date.now();
      const last = getLastActivity();
      if (!last) {
        lastWriteRef.current = now;
        touchLastActivity(now);
        return;
      }

      const timeoutMs = getSessionTimeoutMs();
      const remainingMs = timeoutMs - (now - last);

      if (remainingMs <= 0) {
        performTimeoutLogout();
        return;
      }

      if (remainingMs <= WARNING_BEFORE_LOGOUT_MS) {
        setSecondsLeft(Math.max(1, Math.ceil(remainingMs / 1000)));
        setShowWarning(true);
      } else if (showWarningRef.current) {
        setShowWarning(false);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkSession();
      }
    };

    const handleStorageSync = (e: StorageEvent) => {
      if (e.key === 'token' && !e.newValue) {
        setShowWarning(false);
        logout();
      } else if (e.key === LAST_ACTIVITY_KEY && e.newValue) {
        const ts = Number(e.newValue);
        if (Number.isFinite(ts) && Date.now() - ts < getSessionTimeoutMs() - WARNING_BEFORE_LOGOUT_MS) {
          setShowWarning(false);
        }
      }
    };

    const activityEvents: (keyof WindowEventMap)[] = [
      'mousedown',
      'mousemove',
      'keydown',
      'scroll',
      'touchstart',
      'click',
    ];

    activityEvents.forEach((evt) => {
      window.addEventListener(evt, handleUserActivity, { passive: true });
    });
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('storage', handleStorageSync);
    window.addEventListener('nss-session-timeout-updated', checkSession);

    checkSession();
    const intervalId = window.setInterval(checkSession, 1000);

    return () => {
      activityEvents.forEach((evt) => {
        window.removeEventListener(evt, handleUserActivity);
      });
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('storage', handleStorageSync);
      window.removeEventListener('nss-session-timeout-updated', checkSession);
      window.clearInterval(intervalId);
    };
  }, [isAuthenticated, logout, performTimeoutLogout]);

  if (!isAuthenticated || !showWarning) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl border border-amber-200 max-w-md w-full p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <ShieldAlert size={24} />
          </div>
          <div>
            <h3 className="text-lg font-black text-gray-900">Session Expiring Soon</h3>
            <p className="text-xs sm:text-sm text-gray-600 mt-1 leading-relaxed">
              You have been inactive for a while. For account security, you will be automatically logged out in{' '}
              <span className="font-black text-nss-red">{secondsLeft}s</span>.
            </p>
          </div>
        </div>

        <div className="bg-amber-50 border border-amber-100 rounded-xl px-4 py-2.5 flex items-center justify-between text-xs font-bold text-amber-800">
          <span className="inline-flex items-center gap-1.5">
            <Clock size={14} /> Auto-logout countdown
          </span>
          <span className="font-mono text-sm font-black">{secondsLeft} sec</span>
        </div>

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleManualLogout}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs sm:text-sm transition-colors cursor-pointer"
          >
            <LogOut size={15} /> Logout Now
          </button>
          <button
            type="button"
            onClick={handleStaySignedIn}
            className="flex-1 px-4 py-2.5 rounded-xl bg-nss-blue hover:bg-blue-800 text-white font-bold text-xs sm:text-sm shadow-md shadow-blue-500/20 transition-colors cursor-pointer"
          >
            Stay Logged In
          </button>
        </div>
      </div>
    </div>
  );
}
