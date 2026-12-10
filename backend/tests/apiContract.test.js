// API contract: every endpoint of Section 4 returns the documented fields (no more),
// JSON with a request id, and errors in the shared error shape.
// (SSRF blocking needs the real URL fetcher and is tested through the API in ingest.test.js.)
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, testConfig, fakeUrlFetcher } from './helpers/testServer.js';

const ITEM_SUMMARY_FIELDS = ['createdAt', 'id', 'sourceType', 'sourceUrl', 'title'];
const ITEM_DETAIL_FIELDS = ['chunkCount', 'content', 'createdAt', 'id', 'sourceType', 'sourceUrl', 'title'];
const SOURCE_FIELDS = ['chunkId', 'itemId', 'similarity', 'snippet', 'title'];

const NOTE = { sourceType: 'note', title: 'Learning RAG', content: 'RAG combines retrieval and generation to answer questions.' };
const PAGE = {
  finalUrl: 'https://example.com/rag',
  body: '<title>RAG article</title><body><p>Retrieval augmented generation grounds answers in documents.</p></body>',
};

let server;
beforeEach(async () => {
  // Threshold 0: the fake embeddings score low, and these tests are about the response shape.
  server = await startTestServer({ config: testConfig({ SIMILARITY_THRESHOLD: '0' }), urlFetcher: fakeUrlFetcher(PAGE) });
});
afterEach(async () => {
  await server.close();
});

async function call(method, path, body) {
  const res = await fetch(`${server.baseUrl}/api${path}`, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return {
    status: res.status,
    contentType: res.headers.get('content-type'),
    requestId: res.headers.get('x-request-id'),
    text,
    body: text ? JSON.parse(text) : null,
  };
}

const keys = (object) => Object.keys(object).sort();

function assertJson(res) {
  assert.match(res.contentType ?? '', /^application\/json/);
  assert.match(res.requestId ?? '', /^[0-9a-f-]{36}$/);
}

/** The shared error shape; the body's requestId matches the X-Request-Id header. */
function assertError(res, status, code) {
  assert.equal(res.status, status, `expected ${status} ${code}, got ${res.status} ${res.text}`);
  assertJson(res);
  assert.deepEqual(keys(res.body), ['error', 'requestId']);
  assert.equal(res.body.requestId, res.requestId);
  assert.equal(res.body.error.code, code);
  assert.equal(typeof res.body.error.message, 'string');
  assert.ok(res.body.error.message.length > 0);
  for (const key of keys(res.body.error)) assert.ok(['code', 'details', 'message'].includes(key), `unexpected error field ${key}`);
}

// --- Success responses ------------------------------------------------------------------

test('GET /api/health → 200 { status, database }', async () => {
  const res = await call('GET', '/health');
  assert.equal(res.status, 200);
  assertJson(res);
  assert.deepEqual(res.body, { status: 'ok', database: 'connected' });
});

test('POST /api/ingest → 201 item details, for notes and URLs', async () => {
  const note = await call('POST', '/ingest', NOTE);
  assert.equal(note.status, 201);
  assertJson(note);
  assert.deepEqual(keys(note.body), ITEM_DETAIL_FIELDS);
  assert.equal(note.body.sourceUrl, null);
  assert.equal(note.body.chunkCount, 1);

  const url = await call('POST', '/ingest', { sourceType: 'url', url: 'https://example.com/rag' });
  assert.equal(url.status, 201);
  assert.deepEqual(keys(url.body), ITEM_DETAIL_FIELDS);
  assert.equal(url.body.sourceType, 'url');
  assert.equal(url.body.sourceUrl, 'https://example.com/rag');
  assert.equal(url.body.title, 'RAG article');
});

test('GET /api/items → 200 list of summaries only (no content, no vectors)', async () => {
  await call('POST', '/ingest', NOTE);
  const res = await call('GET', '/items');
  assert.equal(res.status, 200);
  assertJson(res);
  assert.equal(res.body.length, 1);
  assert.deepEqual(keys(res.body[0]), ITEM_SUMMARY_FIELDS);
  assert.doesNotMatch(res.text, /vector|embedding|content/i);
});

test('GET /api/items/:id → 200 the same shape as the ingest response', async () => {
  const created = (await call('POST', '/ingest', NOTE)).body;
  const res = await call('GET', `/items/${created.id}`);
  assert.equal(res.status, 200);
  assertJson(res);
  assert.deepEqual(res.body, created);
});

test('DELETE /api/items/:id → 204 with an empty body', async () => {
  const created = (await call('POST', '/ingest', NOTE)).body;
  const res = await call('DELETE', `/items/${created.id}`);
  assert.equal(res.status, 204);
  assert.equal(res.text, '');
  assert.match(res.requestId ?? '', /^[0-9a-f-]{36}$/);
});

test('POST /api/query → 200 { answer, sources } with documented source fields', async () => {
  await call('POST', '/ingest', NOTE);
  const res = await call('POST', '/query', { question: 'What does RAG combine?' });
  assert.equal(res.status, 200);
  assertJson(res);
  assert.deepEqual(keys(res.body), ['answer', 'sources']);
  assert.equal(typeof res.body.answer, 'string');
  assert.ok(res.body.sources.length > 0);
  for (const source of res.body.sources) {
    assert.deepEqual(keys(source), SOURCE_FIELDS);
    assert.equal(typeof source.similarity, 'number');
  }
});

test('POST /api/query with nothing saved → 200 with an answer and no sources', async () => {
  const res = await call('POST', '/query', { question: 'What is RAG?' });
  assert.equal(res.status, 200);
  assert.deepEqual(keys(res.body), ['answer', 'sources']);
  assert.deepEqual(res.body.sources, []);
});

// --- Error responses ----------------------------------------------------------------------

const ERROR_CASES = [
  ['POST', '/ingest', { sourceType: 'video' }, 400, 'VALIDATION_ERROR'],
  ['POST', '/ingest', [1, 2], 400, 'VALIDATION_ERROR'],
  ['POST', '/ingest', 'text', 400, 'INVALID_JSON'],
  ['POST', '/ingest', { sourceType: 'note', title: ' ', content: 'x' }, 422, 'EMPTY_CONTENT'],
  ['POST', '/ingest', { sourceType: 'note', title: 'Big', content: 'x'.repeat(100_001) }, 413, 'CONTENT_TOO_LARGE'],
  ['POST', '/ingest', { sourceType: 'url', url: 'ftp://example.com' }, 400, 'INVALID_URL'],
  ['POST', '/query', { question: '   ' }, 422, 'EMPTY_QUESTION'],
  ['POST', '/query', { question: 'x'.repeat(1_001) }, 400, 'VALIDATION_ERROR'],
  ['POST', '/query', { question: 'Q', extra: true }, 400, 'VALIDATION_ERROR'],
  ['GET', '/items/999', undefined, 404, 'NOT_FOUND'],
  ['DELETE', '/items/999', undefined, 404, 'NOT_FOUND'],
  ['GET', '/items/abc', undefined, 400, 'VALIDATION_ERROR'],
  ['DELETE', '/items/0', undefined, 400, 'VALIDATION_ERROR'],
  ['GET', '/nope', undefined, 404, 'ROUTE_NOT_FOUND'],
  ['PUT', '/items/1', { title: 'x' }, 404, 'ROUTE_NOT_FOUND'],
  ['PATCH', '/items/1', { title: 'x' }, 404, 'ROUTE_NOT_FOUND'],
  ['DELETE', '/items', undefined, 404, 'ROUTE_NOT_FOUND'],
  ['GET', '/ingest', undefined, 404, 'ROUTE_NOT_FOUND'],
];

for (const [method, path, body, status, code] of ERROR_CASES) {
  const label = body === undefined ? '' : ` ${JSON.stringify(body).slice(0, 50)}`;
  test(`${method} /api${path}${label} → ${status} ${code}`, async () => {
    assertError(await call(method, path, body), status, code);
  });
}

test('malformed JSON and oversized bodies use the error shape too', async () => {
  const malformed = await fetch(`${server.baseUrl}/api/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"question":',
  });
  const malformedBody = await malformed.json();
  assert.equal(malformed.status, 400);
  assert.equal(malformedBody.error.code, 'INVALID_JSON');
  assert.equal(malformedBody.requestId, malformed.headers.get('x-request-id'));

  const huge = await call('POST', '/ingest', { sourceType: 'note', title: 'Huge', content: 'x'.repeat(1_100_000) });
  assertError(huge, 413, 'PAYLOAD_TOO_LARGE');
});

// --- Database failure ------------------------------------------------------------------------

test('when the database is unavailable, every endpoint returns 503 without internals', async () => {
  server.db.close();

  assert.equal((await call('GET', '/health')).status, 503);

  const failing = [
    ['GET', '/items'],
    ['GET', '/items/1'],
    ['DELETE', '/items/1'],
    ['POST', '/ingest', NOTE],
    ['POST', '/query', { question: 'What is RAG?' }],
  ];
  for (const [method, path, body] of failing) {
    const res = await call(method, path, body);
    assertError(res, 503, 'DATABASE_UNAVAILABLE');
    assert.equal(res.body.error.message, 'The database is temporarily unavailable. Please try again.');
    assert.doesNotMatch(res.text, /sqlite|not open|stack|ERR_/i, `${method} ${path} must not leak internals`);
  }
});
