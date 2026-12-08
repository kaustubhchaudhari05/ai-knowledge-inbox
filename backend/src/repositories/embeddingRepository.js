/**
 * Embedding vectors are stored as JSON arrays (see README tradeoffs). Each row
 * records the model that produced it: vectors from different models are never
 * compared, so every read filters by model.
 */
export function createEmbeddingRepository(db) {
  const insertStatement = db.prepare('INSERT INTO embeddings (chunk_id, vector, model) VALUES (?, ?, ?)');
  const findAllByModelStatement = db.prepare('SELECT chunk_id, vector FROM embeddings WHERE model = ? ORDER BY chunk_id');

  return {
    /**
     * Inserts one vector per chunk. Call inside the same transaction as the
     * chunk inserts. UNIQUE(chunk_id, model) rejects duplicates.
     * @param rows [{ chunkId, vector: number[], model }]
     */
    insertMany(rows) {
      for (const { chunkId, vector, model } of rows) {
        insertStatement.run(chunkId, JSON.stringify(vector), model);
      }
      return rows.length;
    },

    /** All vectors produced by `model`: [{ chunkId, vector: number[] }]. */
    findAllByModel(model) {
      return findAllByModelStatement.all(model).map((row) => ({ chunkId: row.chunk_id, vector: JSON.parse(row.vector) }));
    },
  };
}
