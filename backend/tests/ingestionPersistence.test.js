import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, fakeUrlFetcher } from './helpers/testServer.js';
import { openDatabase } from '../src/config/database.js';
import { createItemRepository } from '../src/repositories/itemRepository.js';
import { createChunkRepository } from '../src/repositories/chunkRepository.js';
import { createEmbeddingRepository } from '../src/repositories/embeddingRepository.js';
import { createIngestionService } from '../src/services/ingestionService.js';
import { chunkText } from '../src/services/chunkingService.js';
import { silentLogger } from '../src/utils/logger.js';
import { createEmbeddingService } from '../src/services/embeddingService.js';
import { createFakeAiClient } from '../src/services/ai/fakeAiClient.js';

function longText(paragraphs = 12) {
  return Array.from({ length: paragraphs }, (_, i) => `Paragraph ${i}. ${'This sentence adds some length. '.repeat(12).trim()}`).join('\n\n');
}

function chunksOf(db, itemId) {
  return db.prepare('SELECT * FROM chunks WHERE item_id = ? ORDER BY chunk_index').all(itemId);
}

// --- Through the API ---------------------------------------------------------

let server;
beforeEach(async () => {
  server = await startTestServer({
    urlFetcher: fakeUrlFetcher({ finalUrl: 'https://example.com/long', body: `<title>Long page</title><body><p>${longText(15).split('\n\n').join('</p><p>')}</p></body>` }),
  });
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

test('a long note is stored with its chunks, in order, matching the chunking service', async () => {
  const content = longText();
  const item = await ingest({ sourceType: 'note', title: 'Long note', content });

  const rows = chunksOf(server.db, item.id);
  const expected = chunkText(content);
  assert.ok(expected.length > 1, 'test text must produce several chunks');
  assert.equal(item.chunkCount, expected.length);
  assert.deepEqual(
    rows.map((row) => ({ chunkIndex: row.chunk_index, content: row.content })),
    expected,
  );
  for (const row of rows) {
    assert.equal(row.item_id, item.id);
    assert.match(row.created_at, /Z$/);
  }
});

test('a URL item is stored with its chunks', async () => {
  const item = await ingest({ sourceType: 'url', url: 'https://example.com/long' });
  assert.ok(item.chunkCount > 1);
  assert.equal(chunksOf(server.db, item.id).length, item.chunkCount);
});

test('chunks belong only to their own item', async () => {
  const first = await ingest({ sourceType: 'note', title: 'One', content: 'Alpha text.' });
  const second = await ingest({ sourceType: 'note', title: 'Two', content: longText() });
  assert.deepEqual(chunksOf(server.db, first.id).map((r) => r.content), ['Alpha text.']);
  assert.equal(chunksOf(server.db, second.id).length, second.chunkCount);
  assert.equal(server.db.prepare('SELECT COUNT(*) AS n FROM chunks').get().n, first.chunkCount + second.chunkCount);
});

test('deleting an item in the database also deletes its chunks', async () => {
  const item = await ingest({ sourceType: 'note', title: 'Temp', content: longText() });
  server.db.prepare('DELETE FROM items WHERE id = ?').run(item.id);
  assert.equal(chunksOf(server.db, item.id).length, 0);
});

// --- Transaction behaviour (service level) -----------------------------------

test('if saving a chunk fails, the item is rolled back too', async () => {
  const db = openDatabase(':memory:');
  try {
    const realChunks = createChunkRepository(db);
    const failingChunks = {
      ...realChunks,
      insertMany(itemId, chunks) {
        realChunks.insertMany(itemId, chunks.slice(0, 1)); // first chunk is written...
        throw new Error('disk full'); // ...then the insert fails
      },
    };
    const service = createIngestionService({
      db,
      itemRepository: createItemRepository(db),
      chunkRepository: failingChunks,
      embeddingRepository: createEmbeddingRepository(db),
      embeddingService: createEmbeddingService({ aiClient: createFakeAiClient() }),
      urlFetcher: null,
      logger: silentLogger,
    });

    await assert.rejects(service.ingest({ sourceType: 'note', title: 'T', content: longText() }), /disk full/);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM items').get().n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM chunks').get().n, 0);
    assert.equal(db.isTransaction, false);
  } finally {
    db.close();
  }
});

test('chunkRepository.findByItemId returns chunks in order in API shape', async () => {
  const item = await ingest({ sourceType: 'note', title: 'Ordered', content: longText() });
  const chunks = createChunkRepository(server.db).findByItemId(item.id);
  assert.deepEqual(chunks.map((c) => c.chunkIndex), [...chunks.keys()]);
  assert.deepEqual(Object.keys(chunks[0]).sort(), ['chunkIndex', 'content', 'createdAt', 'id', 'itemId']);
});
