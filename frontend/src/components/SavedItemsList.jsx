import SavedItemRow from './SavedItemRow.jsx';
import StatusMessage from './StatusMessage.jsx';

/**
 * "Saved Knowledge" list with loading, error and empty states.
 * Data and actions come from useItems() (owned by the page).
 */
export default function SavedItemsList({ items, status, error, onRetry, onDelete, deletingIds, deleteError }) {
  if (items === null) {
    if (status === 'error') {
      return (
        <div>
          <StatusMessage type="error">Could not load saved items: {error.message}</StatusMessage>
          <button type="button" className="button button--small" onClick={onRetry}>
            Try again
          </button>
        </div>
      );
    }
    return <StatusMessage type="info">Loading saved items…</StatusMessage>;
  }

  return (
    <div>
      {status === 'error' && <StatusMessage type="error">Could not refresh the list: {error.message}</StatusMessage>}
      {deleteError && <StatusMessage type="error">Could not delete the item: {deleteError.message}</StatusMessage>}
      {items.length === 0 ? (
        <p className="empty-state">Nothing saved yet. Add a note or a web page to get started.</p>
      ) : (
        <ul className="saved-items">
          {items.map((item) => (
            <SavedItemRow key={item.id} item={item} deleting={deletingIds.has(item.id)} onDelete={onDelete} />
          ))}
        </ul>
      )}
    </div>
  );
}
