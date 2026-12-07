import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, fakeUrlFetcher } from './helpers/testServer.js';
import { createEmbeddingService } from '../src/services/embeddingService.js';
import { createFakeAiClient, fakeEmbedding, FAKE_EMBEDDING_MODEL } from '../src/services/ai/fakeAiClient.js';
import { chunkText } from '../src/services/chunkingService.js';
import { AppError } from '../src/utils/errors.js';

function longText(paragraphs = 12) {
  return Array.from({ length: paragraphs }, (_, i) => `Paragraph ${i}. ${'This sentence adds some length. '.repeat(12).trim()}`).join('\n\n');
}

function countRows(db, table) {
  return db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
}

async function postIngest(server, body) {
  return fetch(`${server.baseUrl}/api/ingest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** A fake AI client whose embed() fails with the given error. */
function failingAiClient(error) {
  return { provider: 'fake', embeddingModel: 'failing-model', calls: [], embed: async () => Promise.reject(error) };
}

// --- embeddingService ----------------------------------------------------------

test('embedChunks returns one vector per chunk, in order, with the model name', async () => {
  const service = createEmbeddingService({ aiClient: createFakeAiClient() });
  const chunks = [
    { chunkIndex: 0, content: 'first chunk' },
    { chunkIndex: 1, content: 'second chunk' },
  ];
  const { model, vectors } = await service.embedChunks(chunks);
  assert.equal(model, FAKE_EMBEDDING_MODEL);
  assert.deepEqual(vectors, [fakeEmbedding('first chunk'), fakeEmbedding('second chunk')]);
  assert.equal(service.model, FAKE_EMBEDDING_MODEL);
});

test('embedChunks makes no AI call for no chunks', async () => {
  const aiClient = createFakeAiClient();
  const { vectors } = await createEmbeddingService({ aiClient }).embedChunks([]);
  assert.deepEqual(vectors, []);
  assert.equal(aiClient.calls.length, 0);
});

test('embedChunks rejects a wrong number of vectors', async () => {
  const aiClient = { embeddingModel: 'm', embed: async () => [[1, 2]] };
  await assert.rejects(
    createEmbeddingService({ aiClient }).embedChunks([{ content: 'a' }, { content: 'b' }]),
    (err) => err.code === 'AI_INVALID_RESPONSE' && err.status === 502,
  );
});

// --- During ingestion ------------------------------------------------------------

test('ingestion embeds every chunk of a note exactly once, in order', async () => {
  const server = await startTestServer();
  try {
    const content = longText();
    const res = await postIngest(server, { sourceType: 'note', title: 'Long note', content });
    assert.equal(res.status, 201);

    const expectedChunks = chunkText(content).map((chunk) => chunk.content);
    assert.deepEqual(server.aiClient.calls, [{ operation: 'embed', texts: expectedChunks }]);
  } finally {
    await server.close();
  }
});

test('ingestion embeds the chunks of a URL page', async () => {
  const server = await startTestServer({
    urlFetcher: fakeUrlFetcher({ body: '<title>Page</title><p>Readable page text.</p>' }),
  });
  try {
    const res = await postIngest(server, { sourceType: 'url', url: 'https://example.com/page' });
    assert.equal(res.status, 201);
    assert.deepEqual(server.aiClient.calls, [{ operation: 'embed', texts: ['Readable page text.'] }]);
  } finally {
    await server.close();
  }
});

for (const [status, code] of [
  [429, 'AI_RATE_LIMITED'],
  [502, 'AI_AUTH_FAILED'],
  [503, 'AI_UNAVAILABLE'],
  [504, 'AI_TIMEOUT'],
]) {
  test(`an embedding failure (${code}) returns ${status} and saves nothing`, async () => {
    const server = await startTestServer({ aiClient: failingAiClient(new AppError(status, code, 'AI problem')) });
    try {
      const res = await postIngest(server, { sourceType: 'note', title: 'Note', content: 'Some text.' });
      assert.equal(res.status, status);
      assert.equal((await res.json()).error.code, code);
      assert.equal(countRows(server.db, 'items'), 0);
      assert.equal(countRows(server.db, 'chunks'), 0);
    } finally {
      await server.close();
    }
  });
}

test('an unexpected embedding error returns a generic 500 and saves nothing', async () => {
  const server = await startTestServer({ aiClient: failingAiClient(new Error('internal detail')) });
  try {
    const res = await postIngest(server, { sourceType: 'note', title: 'Note', content: 'Some text.' });
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.error.code, 'INTERNAL_ERROR');
    assert.ok(!JSON.stringify(body).includes('internal detail'));
    assert.equal(countRows(server.db, 'items'), 0);
  } finally {
    await server.close();
  }
});

test('validation errors are returned before any AI call', async () => {
  const server = await startTestServer();
  try {
    const res = await postIngest(server, { sourceType: 'note', title: 'Note', content: '   ' });
    assert.equal(res.status, 422);
    assert.equal(server.aiClient.calls.length, 0);
  } finally {
    await server.close();
  }
});
