import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers/testServer.js';
import { openDatabase } from '../src/config/database.js';
import { createItemRepository } from '../src/repositories/itemRepository.js';
import { createChunkRepository } from '../src/repositories/chunkRepository.js';
import { createEmbeddingRepository } from '../src/repositories/embeddingRepository.js';
import { createIngestionService } from '../src/services/ingestionService.js';
import { createEmbeddingService } from '../src/services/embeddingService.js';
import { createFakeAiClient, fakeEmbedding, FAKE_EMBEDDING_MODEL } from '../src/services/ai/fakeAiClient.js';
import { silentLogger } from '../src/utils/logger.js';

function longText(paragraphs = 12) {
  return Array.from({ length: paragraphs }, (_, i) => `Paragraph ${i}. ${'This sentence adds some length. '.repeat(12).trim()}`).join('\n\n');
}

function count(db, table) {
  return db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
}

// --- Through the API -------------------------------------------------------------

let server;
beforeEach(async () => {
  server = await startTestServer();
});
afterEach(async () => {
  await server.close();
});

async function ingest(body) {
  const res = await fetch(`${server.baseUrl}/api/ingest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.equal(res.status, 201);
  return res.json();
}

test('stores exactly one vector per chunk, with the model name, matching the chunk text', async () => {
  const item = await ingest({ sourceType: 'note', title: 'Long note', content: longText() });
  assert.ok(item.chunkCount > 1);

  const rows = server.db
    .prepare(
      `SELECT c.id AS chunk_id, c.content, e.vector, e.model
         FROM chunks c JOIN embeddings e ON e.chunk_id = c.id
        WHERE c.item_id = ? ORDER BY c.chunk_index`,
    )
    .all(item.id);

  assert.equal(rows.length, item.chunkCount);
  assert.equal(count(server.db, 'embeddings'), item.chunkCount);
  for (const row of rows) {
    assert.equal(row.model, FAKE_EMBEDDING_MODEL);
    assert.deepEqual(JSON.parse(row.vector), fakeEmbedding(row.content), 'each vector belongs to its own chunk');
  }
});

test('the API response does not include vectors', async () => {
  const item = await ingest({ sourceType: 'note', title: 'Note', content: 'Short note.' });
  assert.deepEqual(Object.keys(item).sort(), ['chunkCount', 'content', 'createdAt', 'id', 'sourceType', 'sourceUrl', 'title']);
});

test('deleting an item removes its chunks and embeddings', async () => {
  const keep = await ingest({ sourceType: 'note', title: 'Keep', content: 'Keep me.' });
  const remove = await ingest({ sourceType: 'note', title: 'Remove', content: longText() });

  server.db.prepare('DELETE FROM items WHERE id = ?').run(remove.id);

  assert.equal(count(server.db, 'chunks'), keep.chunkCount);
  assert.equal(count(server.db, 'embeddings'), keep.chunkCount);
});

// --- Repository ----------------------------------------------------------------------

test('findAllByModel returns parsed vectors for one model only', async () => {
  const item = await ingest({ sourceType: 'note', title: 'Note', content: 'Vector text.' });
  const [chunk] = createChunkRepository(server.db).findByItemId(item.id);
  const repository = createEmbeddingRepository(server.db);
  repository.insertMany([{ chunkId: chunk.id, vector: [0.1, 0.2], model: 'other-model' }]);

  assert.deepEqual(repository.findAllByModel(FAKE_EMBEDDING_MODEL), [{ chunkId: chunk.id, vector: fakeEmbedding('Vector text.') }]);
  assert.deepEqual(repository.findAllByModel('other-model'), [{ chunkId: chunk.id, vector: [0.1, 0.2] }]);
  assert.deepEqual(repository.findAllByModel('unknown-model'), []);
});

test('a second vector for the same chunk and model is rejected', async () => {
  const item = await ingest({ sourceType: 'note', title: 'Note', content: 'Only once.' });
  const [chunk] = createChunkRepository(server.db).findByItemId(item.id);
  assert.throws(
    () => createEmbeddingRepository(server.db).insertMany([{ chunkId: chunk.id, vector: [1], model: FAKE_EMBEDDING_MODEL }]),
    /UNIQUE constraint failed/,
  );
  assert.equal(count(server.db, 'embeddings'), 1);
});

test('vectors round-trip through JSON without losing precision', async () => {
  const item = await ingest({ sourceType: 'note', title: 'Note', content: 'Precise.' });
  const [chunk] = createChunkRepository(server.db).findByItemId(item.id);
  const vector = [0.123456789012345, -1e-12, 3.0000000000000004];
  const repository = createEmbeddingRepository(server.db);
  repository.insertMany([{ chunkId: chunk.id, vector, model: 'precision-model' }]);
  assert.deepEqual(repository.findAllByModel('precision-model')[0].vector, vector);
});

// --- Transaction behaviour (service level) ---------------------------------------

test('if saving an embedding fails, the item and its chunks are rolled back', async () => {
  const db = openDatabase(':memory:');
  try {
    const realEmbeddings = createEmbeddingRepository(db);
    const service = createIngestionService({
      db,
      itemRepository: createItemRepository(db),
      chunkRepository: createChunkRepository(db),
      embeddingRepository: {
        ...realEmbeddings,
        insertMany(rows) {
          realEmbeddings.insertMany(rows.slice(0, 1));
          throw new Error('disk full');
        },
      },
      embeddingService: createEmbeddingService({ aiClient: createFakeAiClient() }),
      urlFetcher: null,
      logger: silentLogger,
    });

    await assert.rejects(service.ingest({ sourceType: 'note', title: 'T', content: longText() }), /disk full/);
    assert.equal(count(db, 'items'), 0);
    assert.equal(count(db, 'chunks'), 0);
    assert.equal(count(db, 'embeddings'), 0);
    assert.equal(db.isTransaction, false);
  } finally {
    db.close();
  }
});
