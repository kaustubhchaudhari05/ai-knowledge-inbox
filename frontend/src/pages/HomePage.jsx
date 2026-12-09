import AddContentForm from '../components/AddContentForm.jsx';
import SavedItemsList from '../components/SavedItemsList.jsx';
import { useItems } from '../hooks/useItems.js';

/**
 * Main page. The Ask AI section is added in the next Phase 5 step.
 */
export default function HomePage() {
  const { items, status, error, refresh, deleteItem, deletingIds, deleteError } = useItems();

  return (
    <div className="home">
      <section className="card" aria-labelledby="add-content-heading">
        <h2 id="add-content-heading">Add content</h2>
        <AddContentForm onSaved={refresh} />
      </section>

      <section className="card" aria-labelledby="saved-heading">
        <h2 id="saved-heading">
          Saved knowledge{items && items.length > 0 ? ` (${items.length})` : ''}
        </h2>
        <SavedItemsList
          items={items}
          status={status}
          error={error}
          onRetry={refresh}
          onDelete={deleteItem}
          deletingIds={deletingIds}
          deleteError={deleteError}
        />
      </section>
    </div>
  );
}
