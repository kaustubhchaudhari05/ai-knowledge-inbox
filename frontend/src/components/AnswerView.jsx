import { useId } from 'react';
import SourceList from './SourceList.jsx';

const CITATION_PATTERN = /\[(\d+)\]/g;

/**
 * Splits the answer into text and citation parts. Only `[n]` with a matching
 * source (1 ≤ n ≤ sourceCount) becomes a citation; anything else stays text.
 */
export function splitCitations(answer, sourceCount) {
  const parts = [];
  let lastIndex = 0;
  for (const match of answer.matchAll(CITATION_PATTERN)) {
    const number = Number(match[1]);
    if (number < 1 || number > sourceCount) continue;
    if (match.index > lastIndex) parts.push({ type: 'text', text: answer.slice(lastIndex, match.index) });
    parts.push({ type: 'citation', number });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < answer.length) parts.push({ type: 'text', text: answer.slice(lastIndex) });
  return parts;
}

/** The question that was asked, the answer with linked citations, and its sources. */
export default function AnswerView({ question, answer, sources, isDeleted }) {
  const idPrefix = `source-${useId().replace(/:/g, '')}`;

  return (
    <div className="answer" aria-live="polite">
      <p className="answer__question">
        <span className="answer__label">You asked:</span> {question}
      </p>
      <p className="answer__text">
        {splitCitations(answer, sources.length).map((part, index) =>
          part.type === 'text' ? (
            <span key={index}>{part.text}</span>
          ) : (
            <a
              key={index}
              className="citation"
              href={`#${idPrefix}-${part.number}`}
              aria-label={`Source ${part.number}: ${sources[part.number - 1].title}`}
            >
              [{part.number}]
            </a>
          ),
        )}
      </p>

      {sources.length > 0 ? (
        <>
          <h3 className="answer__sources-heading">Sources</h3>
          <SourceList sources={sources} idPrefix={idPrefix} isDeleted={isDeleted} />
        </>
      ) : (
        <p className="hint">No saved content was used for this answer.</p>
      )}
    </div>
  );
}
