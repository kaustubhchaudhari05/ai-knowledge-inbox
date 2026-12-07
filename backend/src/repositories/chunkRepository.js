/** Maps a chunks row to the API shape (camelCase). */
function toChunk(row) {
  return {
    id: row.id,
    itemId: row.item_id,
    chunkIndex: row.chunk_index,
    content: row.content,
    createdAt: row.created_at,
  };
}

export function createChunkRepository(db) {
  const insertStatement = db.prepare('INSERT INTO chunks (item_id, chunk_index, content) VALUES (?, ?, ?) RETURNING *');
  const findByItemIdStatement = db.prepare('SELECT * FROM chunks WHERE item_id = ? ORDER BY chunk_index');

  return {
    /**
     * Inserts the chunks of one item and returns them as stored.
     * Call inside a transaction together with the item insert.
     */
    insertMany(itemId, chunks) {
      return chunks.map(({ chunkIndex, content }) => toChunk(insertStatement.get(itemId, chunkIndex, content)));
    },

    /** All chunks of an item, in order. */
    findByItemId(itemId) {
      return findByItemIdStatement.all(itemId).map(toChunk);
    },
  };
}
