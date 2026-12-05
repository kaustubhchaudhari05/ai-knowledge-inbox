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

export function createItemRepository(db) {
  const insertStatement = db.prepare(
    'INSERT INTO items (title, content, source_type, source_url) VALUES (?, ?, ?, ?) RETURNING *',
  );
  const findByIdStatement = db.prepare('SELECT * FROM items WHERE id = ?');

  return {
    /** Inserts an item and returns it as stored (with id and created_at). */
    insert({ title, content, sourceType, sourceUrl = null }) {
      return toItem(insertStatement.get(title, content, sourceType, sourceUrl));
    },

    findById(id) {
      const row = findByIdStatement.get(id);
      return row ? toItem(row) : null;
    },
  };
}
