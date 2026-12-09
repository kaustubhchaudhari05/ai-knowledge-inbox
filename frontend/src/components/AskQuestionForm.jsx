import { useState } from 'react';
import { useAskQuestion } from '../hooks/useAskQuestion.js';
import { LIMITS } from '../utils/limits.js';
import AnswerView from './AnswerView.jsx';
import StatusMessage from './StatusMessage.jsx';

/**
 * "Ask AI" section: question input, loading state, answer with citations and sources.
 * @param {{ deletedItemIds?: Set<number> }} props items deleted since the answer; their sources are marked
 */
export default function AskQuestionForm({ deletedItemIds }) {
  const [question, setQuestion] = useState('');
  const [validationError, setValidationError] = useState(null);
  const { status, question: askedQuestion, result, error, ask } = useAskQuestion();
  const asking = status === 'asking';

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmed = question.trim();
    if (trimmed === '') {
      setValidationError('Enter a question.');
      return;
    }
    setValidationError(null);
    await ask(trimmed);
  }

  return (
    <div className="ask">
      <form onSubmit={handleSubmit} noValidate aria-busy={asking}>
        <fieldset className="form-fields" disabled={asking}>
          <legend className="visually-hidden">Question</legend>
          <label className="field">
            <span className="field__label">Question</span>
            <textarea
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              rows={3}
              maxLength={LIMITS.questionMaxLength}
              placeholder="What do my notes say about…?"
            />
          </label>
        </fieldset>

        <div className="form-actions">
          <button type="submit" className="button button--primary" disabled={asking}>
            {asking ? 'Asking…' : 'Ask'}
          </button>
          {asking && <span className="hint">Searching your saved content and writing an answer…</span>}
        </div>

        {validationError && <StatusMessage type="error">{validationError}</StatusMessage>}
        {!validationError && status === 'error' && <StatusMessage type="error">{error.message}</StatusMessage>}
      </form>

      {status === 'success' && (
        <AnswerView
          question={askedQuestion}
          answer={result.answer}
          sources={result.sources}
          isDeleted={(itemId) => deletedItemIds?.has(itemId) ?? false}
        />
      )}
    </div>
  );
}
