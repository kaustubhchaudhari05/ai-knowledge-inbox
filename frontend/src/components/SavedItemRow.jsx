import { formatDateTime } from '../utils/formatDate.js';

const SOURCE_LABELS = { note: 'Note', url: 'URL' };

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** One saved item: title, type, date, link for URLs, and a delete button. */
export default function SavedItemRow({ item, deleting, onDelete }) {
  function handleDelete() {
    if (window.confirm(`Delete “${item.title}”? It will no longer be used to answer questions.`)) {
      onDelete(item.id);
    }
  }

  return (
    <li className="saved-item">
      <div className="saved-item__main">
        <span className="saved-item__title">{item.title}</span>
        <span className="saved-item__meta">
          <span className={`badge badge--${item.sourceType}`}>{SOURCE_LABELS[item.sourceType] ?? item.sourceType}</span>
          <time dateTime={item.createdAt}>{formatDateTime(item.createdAt)}</time>
          {item.sourceUrl && (
            <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer" title={item.sourceUrl}>
              {hostOf(item.sourceUrl)}
            </a>
          )}
        </span>
      </div>
      <button
        type="button"
        className="button button--danger button--small"
        onClick={handleDelete}
        disabled={deleting}
        aria-label={`Delete ${item.title}`}
      >
        {deleting ? 'Deleting…' : 'Delete'}
      </button>
    </li>
  );
}
