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

    /**
     * Chunks with the item they come from, for citations. Unknown ids are
     * skipped; the result is in no particular order.
     * @returns [{ chunkId, itemId, chunkIndex, content, title, sourceType, sourceUrl }]
     */
    findSourcesByIds(chunkIds) {
      if (chunkIds.length === 0) return [];
      const placeholders = chunkIds.map(() => '?').join(', ');
      const rows = db
        .prepare(
          `SELECT c.id AS chunk_id, c.item_id, c.chunk_index, c.content, i.title, i.source_type, i.source_url
             FROM chunks c JOIN items i ON i.id = c.item_id
            WHERE c.id IN (${placeholders})`,
        )
        .all(...chunkIds);
      return rows.map((row) => ({
        chunkId: row.chunk_id,
        itemId: row.item_id,
        chunkIndex: row.chunk_index,
        content: row.content,
        title: row.title,
        sourceType: row.source_type,
        sourceUrl: row.source_url,
      }));
    },
  };
}
