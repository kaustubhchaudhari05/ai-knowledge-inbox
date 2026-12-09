import { useCallback, useState } from 'react';
import { saveNote as saveNoteRequest, saveUrl as saveUrlRequest } from '../services/ingestService.js';

const IDLE = { status: 'idle', item: null, error: null };

/**
 * Saves notes and URLs and tracks the request state.
 * status: 'idle' | 'saving' | 'success' | 'error'
 * The save functions resolve to the created item, or null on failure (the error is in state).
 */
export function useIngest() {
  const [state, setState] = useState(IDLE);

  const run = useCallback(async (request) => {
    setState({ status: 'saving', item: null, error: null });
    try {
      const item = await request();
      setState({ status: 'success', item, error: null });
      return item;
    } catch (error) {
      setState({ status: 'error', item: null, error });
      return null;
    }
  }, []);

  const saveNote = useCallback((note) => run(() => saveNoteRequest(note)), [run]);
  const saveUrl = useCallback((url) => run(() => saveUrlRequest(url)), [run]);
  const reset = useCallback(() => setState(IDLE), []);

  return { ...state, saveNote, saveUrl, reset };
}
