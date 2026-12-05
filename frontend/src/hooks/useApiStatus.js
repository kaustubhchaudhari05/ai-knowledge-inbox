import { useEffect, useState } from 'react';
import { getHealth } from '../services/healthService.js';

/**
 * Checks the backend health once on mount.
 * Returns { status: 'checking' | 'online' | 'offline', message }.
 */
export function useApiStatus() {
  const [state, setState] = useState({ status: 'checking', message: null });

  useEffect(() => {
    let cancelled = false;

    getHealth()
      .then((health) => {
        if (cancelled) return;
        const online = health.status === 'ok' && health.database === 'connected';
        setState({ status: online ? 'online' : 'offline', message: online ? null : 'Database unavailable' });
      })
      .catch((err) => {
        if (!cancelled) setState({ status: 'offline', message: err.message });
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
