import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, testConfig } from './helpers/testServer.js';
import { createFakeAiClient } from '../src/services/ai/fakeAiClient.js';
import { NO_CONTENT_TEXT, NO_RELEVANT_CONTENT_TEXT } from '../src/services/queryService.js';
import { QUERY_LIMITS } from '../src/validators/queryValidator.js';
import { AppError } from '../src/utils/errors.js';

// Fake vectors score low, so most tests search with threshold 0.
let server;
async function start({ threshold = '0', aiClient } = {}) {
  server = await startTestServer({ config: testConfig({ SIMILARITY_THRESHOLD: threshold }), aiClient });
  return server;
}
afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function post(path, body) {
  const res = await fetch(`${server.baseUrl}/api${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

async function saveNote(title, content) {
  const { status, body } = await post('/ingest', { sourceType: 'note', title, content });
  assert.equal(status, 201);
  return body;
}

const chunkOf = (itemId) => server.db.prepare('SELECT id, content FROM chunks WHERE item_id = ? ORDER BY chunk_index').all(itemId);

test('answers a question with citations that map to real chunks and items', async () => {
  await start();
  const rag = await saveNote('Learning RAG', 'Retrieval augmented generation combines retrieval with generation.');
  await saveNote('Gardening', 'Tomatoes need sunlight and water.');

  const { status, body } = await post('/query', { question: 'What is retrieval augmented generation?' });

  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body).sort(), ['answer', 'sources']);
  assert.equal(body.answer, 'Fake answer based on the saved content [1].');
  assert.equal(body.sources.length, 1);
  const [source] = body.sources;
  const [chunk] = chunkOf(rag.id);
  assert.deepEqual(Object.keys(source).sort(), ['chunkId', 'itemId', 'similarity', 'snippet', 'title']);
  assert.equal(source.itemId, rag.id);
  assert.equal(source.title, 'Learning RAG');
  assert.equal(source.chunkId, chunk.id);
  assert.equal(source.snippet, chunk.content);
  assert.ok(source.similarity > 0 && source.similarity <= 1);
});

test('cites the sources the model refers to, renumbered in order of mention', async () => {
  // The model cites the third and first prompt sources; the response numbers them [1] and [2].
  await start({ aiClient: createFakeAiClient({ chatReply: 'Point A [S3]. Point B [S1]. Invented [S8].' }) });
  for (let i = 0; i < 3; i += 1) await saveNote(`Note ${i}`, `Shared topic words, item number ${i}.`);

  const { body } = await post('/query', { question: 'shared topic words' });
  assert.equal(body.answer, 'Point A [1]. Point B [2]. Invented.');
  assert.equal(body.sources.length, 2);

  const prompt = server.aiClient.calls.find((c) => c.operation === 'chat').messages[1].content;
  for (const [n, label] of [[0, 'S3'], [1, 'S1']]) {
    const source = body.sources[n];
    assert.ok(prompt.includes(`[${label}] ${source.title}\n"""\n${chunkOf(source.itemId)[0].content}`), `source ${n + 1} is prompt ${label}`);
  }
});

test('with no saved content, says so without calling the AI', async () => {
  await start();
  const { status, body } = await post('/query', { question: 'What is RAG?' });
  assert.equal(status, 200);
  assert.deepEqual(body, { answer: NO_CONTENT_TEXT, sources: [] });
  assert.equal(server.aiClient.calls.length, 0);
});

test('with no relevant chunks, says so without calling the LLM', async () => {
  await start({ threshold: '0.99' });
  await saveNote('Gardening', 'Tomatoes need sunlight and water.');
  const { status, body } = await post('/query', { question: 'quantum chromodynamics' });
  assert.equal(status, 200);
  assert.deepEqual(body, { answer: NO_RELEVANT_CONTENT_TEXT, sources: [] });
  assert.equal(server.aiClient.calls.filter((c) => c.operation === 'chat').length, 0);
});

test('validates the request', async () => {
  await start();
  const cases = [
    [[], 400, 'VALIDATION_ERROR'],
    [{}, 400, 'VALIDATION_ERROR'],
    [{ question: 42 }, 400, 'VALIDATION_ERROR'],
    [{ question: 'q', extra: true }, 400, 'VALIDATION_ERROR'],
    [{ question: 'x'.repeat(QUERY_LIMITS.questionMaxLength + 1) }, 400, 'VALIDATION_ERROR'],
    [{ question: '   \n ' }, 422, 'EMPTY_QUESTION'],
    ['{not json', 400, 'INVALID_JSON'],
  ];
  for (const [body, status, code] of cases) {
    const res = await post('/query', body);
    assert.equal(res.status, status, JSON.stringify(body).slice(0, 40));
    assert.equal(res.body.error.code, code);
    assert.ok(res.body.requestId);
  }
  assert.equal(server.aiClient.calls.length, 0, 'invalid requests never reach the AI');
});

test('a question at the length limit is accepted and trimmed', async () => {
  await start();
  await saveNote('Note', 'Alpha.');
  const { status } = await post('/query', { question: `  ${'a'.repeat(QUERY_LIMITS.questionMaxLength)}  ` });
  assert.equal(status, 200);
  assert.equal(server.aiClient.calls.at(-1).messages[1].content.endsWith(`Question: ${'a'.repeat(QUERY_LIMITS.questionMaxLength)}`), true);
});

test('AI failures return their status and a safe error', async () => {
  const aiClient = createFakeAiClient();
  await start({ aiClient });
  await saveNote('Note', 'Alpha beta.');
  aiClient.chat = async () => {
    throw new AppError(429, 'AI_RATE_LIMITED', 'The AI provider rate limit was reached. Please wait and try again.', { retryAfterSeconds: 7 });
  };

  const { status, body } = await post('/query', { question: 'alpha' });
  assert.equal(status, 429);
  assert.equal(body.error.code, 'AI_RATE_LIMITED');
  assert.deepEqual(body.error.details, { retryAfterSeconds: 7 });
});

test('GET /api/query is not routed (404)', async () => {
  await start();
  const res = await fetch(`${server.baseUrl}/api/query`);
  assert.equal(res.status, 404);
});
