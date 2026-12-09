/** Maps an items row to the API shape (camelCase). */
function toItem(row) {
  return {
    id: row.id,
    title: row.title,
    sourceType: row.source_type,
    sourceUrl: row.source_url,
    content: row.content,
    createdAt: row.created_at,
  };
}

/** List shape: no content, so the list stays small. */
function toItemSummary(row) {
  return {
    id: row.id,
    title: row.title,
    sourceType: row.source_type,
    sourceUrl: row.source_url,
    createdAt: row.created_at,
  };
}

export function createItemRepository(db) {
  const insertStatement = db.prepare(
    'INSERT INTO items (title, content, source_type, source_url) VALUES (?, ?, ?, ?) RETURNING *',
  );
  const findByIdStatement = db.prepare('SELECT * FROM items WHERE id = ?');
  const findAllStatement = db.prepare(
    'SELECT id, title, source_type, source_url, created_at FROM items ORDER BY created_at DESC, id DESC',
  );
  const findDetailsByIdStatement = db.prepare(
    'SELECT i.*, (SELECT COUNT(*) FROM chunks c WHERE c.item_id = i.id) AS chunk_count FROM items i WHERE i.id = ?',
  );
  const deleteByIdStatement = db.prepare('DELETE FROM items WHERE id = ?');

  return {
    /** Inserts an item and returns it as stored (with id and created_at). */
    insert({ title, content, sourceType, sourceUrl = null }) {
      return toItem(insertStatement.get(title, content, sourceType, sourceUrl));
    },

    findById(id) {
      const row = findByIdStatement.get(id);
      return row ? toItem(row) : null;
    },

    /** All items, newest first, without content. */
    findAll() {
      return findAllStatement.all().map(toItemSummary);
    },

    /** One item with its content and chunk count, or null. */
    findDetailsById(id) {
      const row = findDetailsByIdStatement.get(id);
      return row ? { ...toItem(row), chunkCount: row.chunk_count } : null;
    },

    /**
     * Deletes an item; ON DELETE CASCADE removes its chunks and embeddings in
     * the same statement (atomic). Returns true if an item was deleted.
     */
    deleteById(id) {
      return deleteByIdStatement.run(id).changes > 0;
    },
  };
}
