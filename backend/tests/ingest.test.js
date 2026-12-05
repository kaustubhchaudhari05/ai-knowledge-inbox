import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers/testServer.js';
import { INGEST_LIMITS } from '../src/validators/ingestValidator.js';

let server;
beforeEach(async () => {
  server = await startTestServer();
});
afterEach(async () => {
  await server.close();
});

function postIngest(body) {
  return fetch(`${server.baseUrl}/api/ingest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function itemCount() {
  return server.db.prepare('SELECT COUNT(*) AS n FROM items').get().n;
}

async function expectError(res, status, code) {
  assert.equal(res.status, status);
  const body = await res.json();
  assert.equal(body.error.code, code);
  assert.equal(typeof body.error.message, 'string');
  assert.equal(itemCount(), 0, 'nothing may be saved on error');
  return body;
}

test('saves a note and returns 201 with the created item', async () => {
  const res = await postIngest({ sourceType: 'note', title: '  Learning RAG ', content: 'RAG combines retrieval\r\nand generation.\n' });
  assert.equal(res.status, 201);

  const item = await res.json();
  assert.equal(typeof item.id, 'number');
  assert.equal(item.title, 'Learning RAG');
  assert.equal(item.content, 'RAG combines retrieval\nand generation.');
  assert.equal(item.sourceType, 'note');
  assert.equal(item.sourceUrl, null);
  assert.match(item.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

  const row = server.db.prepare('SELECT * FROM items WHERE id = ?').get(item.id);
  assert.equal(row.title, 'Learning RAG');
  assert.equal(row.content, item.content);
  assert.equal(row.source_type, 'note');
});

test('rejects a body that is not an object', async () => {
  await expectError(await postIngest('[]'), 400, 'VALIDATION_ERROR');
  // express.json() (strict mode) already rejects top-level primitives.
  await expectError(await postIngest('"text"'), 400, 'INVALID_JSON');
});

test('rejects a missing or unknown sourceType', async () => {
  await expectError(await postIngest({ title: 't', content: 'c' }), 400, 'VALIDATION_ERROR');
  await expectError(await postIngest({ sourceType: 'pdf', title: 't', content: 'c' }), 400, 'VALIDATION_ERROR');
});

test('rejects missing fields and wrong types', async () => {
  const missing = await expectError(await postIngest({ sourceType: 'note', content: 'c' }), 400, 'VALIDATION_ERROR');
  assert.equal(missing.error.details.field, 'title');
  await expectError(await postIngest({ sourceType: 'note', title: 't' }), 400, 'VALIDATION_ERROR');
  await expectError(await postIngest({ sourceType: 'note', title: 't', content: 42 }), 400, 'VALIDATION_ERROR');
});

test('rejects unknown fields', async () => {
  const body = await expectError(
    await postIngest({ sourceType: 'note', title: 't', content: 'c', url: 'https://x.test' }),
    400,
    'VALIDATION_ERROR',
  );
  assert.deepEqual(body.error.details.fields, ['url']);
});

test('rejects blank title or content with 422', async () => {
  const blankContent = await expectError(await postIngest({ sourceType: 'note', title: 't', content: ' \n\t ' }), 422, 'EMPTY_CONTENT');
  assert.equal(blankContent.error.details.field, 'content');
  await expectError(await postIngest({ sourceType: 'note', title: '   ', content: 'c' }), 422, 'EMPTY_CONTENT');
});

test('enforces length limits', async () => {
  await expectError(
    await postIngest({ sourceType: 'note', title: 'x'.repeat(INGEST_LIMITS.titleMaxLength + 1), content: 'c' }),
    400,
    'VALIDATION_ERROR',
  );
  await expectError(
    await postIngest({ sourceType: 'note', title: 't', content: 'x'.repeat(INGEST_LIMITS.contentMaxLength + 1) }),
    413,
    'CONTENT_TOO_LARGE',
  );

  const atLimit = await postIngest({ sourceType: 'note', title: 'x'.repeat(INGEST_LIMITS.titleMaxLength), content: 'y'.repeat(INGEST_LIMITS.contentMaxLength) });
  assert.equal(atLimit.status, 201);
});

test('validates URL requests and reports URL ingestion as not implemented yet', async () => {
  await expectError(await postIngest({ sourceType: 'url' }), 400, 'VALIDATION_ERROR');
  await expectError(await postIngest({ sourceType: 'url', url: '  ' }), 422, 'EMPTY_CONTENT');
  await expectError(await postIngest({ sourceType: 'url', url: 'https://example.com', title: 't' }), 400, 'VALIDATION_ERROR');
  await expectError(await postIngest({ sourceType: 'url', url: 'https://example.com' }), 501, 'NOT_IMPLEMENTED');
});
