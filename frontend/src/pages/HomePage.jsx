import AddContentForm from '../components/AddContentForm.jsx';
import AskQuestionForm from '../components/AskQuestionForm.jsx';
import SavedItemsList from '../components/SavedItemsList.jsx';
import { useItems } from '../hooks/useItems.js';

/** Main page: add content and saved knowledge on one side, Ask AI on the other (stacked on small screens). */
export default function HomePage() {
  const { items, status, error, refresh, deleteItem, deletingIds, deleteError, deletedIds } = useItems();

  return (
    <div className="home">
      <div className="home__column">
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

      <div className="home__column">
        <section className="card" aria-labelledby="ask-heading">
          <h2 id="ask-heading">Ask AI</h2>
          <AskQuestionForm deletedItemIds={deletedIds} />
        </section>
      </div>
    </div>
  );
}
