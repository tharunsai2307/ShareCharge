import { useEffect, useRef } from 'react';
import { invalidateClientCachePrefix } from './clientCache';

export const AUTO_REFRESH_MS = 60_000;

/**
 * Triggers a silent background reload every 60 seconds while the tab is visible,
 * bypassing cached GET responses so operators always see fresh data.
 */
export function useAutoRefresh(reload: () => void | Promise<unknown>, intervalMs = AUTO_REFRESH_MS) {
  const reloadRef = useRef(reload);
  reloadRef.current = reload;

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        invalidateClientCachePrefix('');
        void reloadRef.current();
      }
    }, intervalMs);

    return () => window.clearInterval(id);
  }, [intervalMs]);
}
