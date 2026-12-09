import { useCallback, useState } from 'react';
import { askQuestion } from '../services/queryService.js';

const IDLE = { status: 'idle', question: null, result: null, error: null };

/**
 * Sends a question to the RAG endpoint and tracks the request state.
 * status: 'idle' | 'asking' | 'success' | 'error'
 * `question` is the question that was sent (the input may change afterwards).
 * `ask` resolves to the result { answer, sources }, or null on failure (the error is in state).
 */
export function useAskQuestion() {
  const [state, setState] = useState(IDLE);

  const ask = useCallback(async (question) => {
    setState({ status: 'asking', question, result: null, error: null });
    try {
      const result = await askQuestion(question);
      setState({ status: 'success', question, result, error: null });
      return result;
    } catch (error) {
      setState({ status: 'error', question, result: null, error });
      return null;
    }
  }, []);

  const reset = useCallback(() => setState(IDLE), []);

  return { ...state, ask, reset };
}
