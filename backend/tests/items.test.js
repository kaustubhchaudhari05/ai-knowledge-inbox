import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, fakeUrlFetcher } from './helpers/testServer.js';

let server;
beforeEach(async () => {
  server = await startTestServer({
    urlFetcher: fakeUrlFetcher({ finalUrl: 'https://example.com/page', body: '<title>Example page</title><body><p>Page text.</p></body>' }),
  });
});
afterEach(async () => {
  await server.close();
});

async function request(method, path, body) {
  const res = await fetch(`${server.baseUrl}/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function ingest(body) {
  const res = await request('POST', '/ingest', body);
  assert.equal(res.status, 201);
  return res.body;
}

function longText(paragraphs = 12) {
  return Array.from({ length: paragraphs }, (_, i) => `Paragraph ${i}. ${'This sentence adds some length. '.repeat(12).trim()}`).join('\n\n');
}

const count = (table) => server.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

// --- GET /api/items ------------------------------------------------------------------

test('lists no items when nothing is saved', async () => {
  assert.deepEqual(await request('GET', '/items'), { status: 200, body: [] });
});

test('lists items newest first, without content or vectors', async () => {
  const first = await ingest({ sourceType: 'note', title: 'First', content: 'One.' });
  const second = await ingest({ sourceType: 'url', url: 'https://example.com/page' });
  // Same-millisecond timestamps are ordered by id.
  const { status, body } = await request('GET', '/items');

  assert.equal(status, 200);
  assert.deepEqual(body, [
    { id: second.id, title: 'Example page', sourceType: 'url', sourceUrl: 'https://example.com/page', createdAt: second.createdAt },
    { id: first.id, title: 'First', sourceType: 'note', sourceUrl: null, createdAt: first.createdAt },
  ]);
});

test('orders by creation time, not by id', async () => {
  const older = await ingest({ sourceType: 'note', title: 'Older', content: 'A.' });
  const newer = await ingest({ sourceType: 'note', title: 'Newer', content: 'B.' });
  server.db.prepare('UPDATE items SET created_at = ? WHERE id = ?').run('2000-01-01T00:00:00.000Z', newer.id);
  const { body } = await request('GET', '/items');
  assert.deepEqual(body.map((item) => item.id), [older.id, newer.id]);
});

// --- GET /api/items/:id --------------------------------------------------------------

test('returns one item with its content and chunk count', async () => {
  const created = await ingest({ sourceType: 'note', title: 'Long', content: longText() });
  const { status, body } = await request('GET', `/items/${created.id}`);
  assert.equal(status, 200);
  assert.deepEqual(body, created, 'same shape as the ingest response');
  assert.ok(body.chunkCount > 1);
});

test('unknown item ids are 404', async () => {
  const { status, body } = await request('GET', '/items/999');
  assert.equal(status, 404);
  assert.equal(body.error.code, 'NOT_FOUND');
  assert.equal(body.error.message, 'Item 999 not found');
});

test('ids that are not positive integers are 400', async () => {
  for (const id of ['abc', '0', '-1', '1.5', '01', '1e3', '99999999999999999999']) {
    for (const method of ['GET', 'DELETE']) {
      const { status, body } = await request(method, `/items/${id}`);
      assert.equal(status, 400, `${method} ${id}`);
      assert.equal(body.error.code, 'VALIDATION_ERROR');
      assert.deepEqual(body.error.details, { field: 'id' });
    }
  }
});

// --- DELETE /api/items/:id -----------------------------------------------------------

test('deletes an item with its chunks and embeddings, leaving other items alone', async () => {
  const keep = await ingest({ sourceType: 'note', title: 'Keep', content: 'Keep me.' });
  const remove = await ingest({ sourceType: 'note', title: 'Remove', content: longText() });

  const res = await request('DELETE', `/items/${remove.id}`);
  assert.deepEqual(res, { status: 204, body: null });

  assert.equal((await request('GET', `/items/${remove.id}`)).status, 404);
  assert.deepEqual((await request('GET', '/items')).body.map((item) => item.id), [keep.id]);
  assert.equal(count('chunks'), keep.chunkCount);
  assert.equal(count('embeddings'), keep.chunkCount);
});

test('deleting a missing item is 404, also the second time', async () => {
  const item = await ingest({ sourceType: 'note', title: 'Once', content: 'Once.' });
  assert.equal((await request('DELETE', `/items/${item.id}`)).status, 204);
  const again = await request('DELETE', `/items/${item.id}`);
  assert.equal(again.status, 404);
  assert.equal(again.body.error.code, 'NOT_FOUND');
});

test('deleted content is no longer used to answer questions', async () => {
  const item = await ingest({ sourceType: 'note', title: 'Secret plan', content: 'Alpha beta gamma.' });
  await request('DELETE', `/items/${item.id}`);
  const { body } = await request('POST', '/query', { question: 'alpha beta gamma' });
  assert.deepEqual(body.sources, []);
  assert.match(body.answer, /not saved any content/);
});
