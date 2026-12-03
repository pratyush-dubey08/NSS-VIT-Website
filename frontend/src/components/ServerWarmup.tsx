'use client';

import { useEffect } from 'react';
import { warmUpBackend } from '@/lib/axios';

export default function ServerWarmup() {
  useEffect(() => {
    warmUpBackend();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        warmUpBackend();
      }
    }, 8 * 60 * 1000);

    return () => window.clearInterval(interval);
  }, []);

  return null;
}
