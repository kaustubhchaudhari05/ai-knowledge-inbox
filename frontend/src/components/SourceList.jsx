/**
 * Numbered sources of an answer. Source n has the element id `${idPrefix}-${n}`,
 * so `[n]` markers in the answer can link to it.
 * `isDeleted(itemId)` marks sources whose item was deleted after the answer was given.
 */
export default function SourceList({ sources, idPrefix, isDeleted = () => false }) {
  return (
    <ol className="sources">
      {sources.map((source, index) => (
        <li
          key={source.chunkId}
          id={`${idPrefix}-${index + 1}`}
          className={isDeleted(source.itemId) ? 'source source--deleted' : 'source'}
          tabIndex={-1}
        >
          <div className="source__header">
            <span className="source__number">[{index + 1}]</span>
            <span className="source__title">{source.title}</span>
            {isDeleted(source.itemId) && <span className="badge">deleted</span>}
            <span className="source__similarity" title="Cosine similarity between the question and this passage">
              similarity {source.similarity.toFixed(2)}
            </span>
          </div>
          <blockquote className="source__snippet">{source.snippet}</blockquote>
        </li>
      ))}
    </ol>
  );
}
