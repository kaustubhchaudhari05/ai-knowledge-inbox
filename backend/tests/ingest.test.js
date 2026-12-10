import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, fakeUrlFetcher } from './helpers/testServer.js';
import { INGEST_LIMITS } from '../src/validators/ingestValidator.js';
import { createUrlFetcher } from '../src/services/urlFetcher.js';
import { AppError } from '../src/utils/errors.js';
import { JAVASCRIPT_REQUIRED_MESSAGE } from '../src/services/ingestionService.js';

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
  assert.equal(server.db.prepare('SELECT COUNT(*) AS n FROM chunks').get().n, 0, 'no chunks may be saved on error');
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
  assert.equal(item.chunkCount, 1);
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

test('validates URL requests', async () => {
  await expectError(await postIngest({ sourceType: 'url' }), 400, 'VALIDATION_ERROR');
  await expectError(await postIngest({ sourceType: 'url', url: '  ' }), 422, 'EMPTY_CONTENT');
  await expectError(await postIngest({ sourceType: 'url', url: 'https://example.com', title: 't' }), 400, 'VALIDATION_ERROR');
  await expectError(await postIngest({ sourceType: 'url', url: 'not a url' }), 400, 'INVALID_URL');
  await expectError(await postIngest({ sourceType: 'url', url: 'ftp://example.com/file' }), 400, 'INVALID_URL');
});

// URL ingestion through the API, with a fake fetcher (no real website).
async function withFetcher(fetcher, run) {
  await server.close();
  server = await startTestServer({ urlFetcher: fetcher });
  await run();
}

test('saves a URL with its extracted title and text', async () => {
  const fetcher = fakeUrlFetcher({
    finalUrl: 'https://example.com/articles/rag',
    body: '<html><head><title>What is RAG?</title></head><body><nav>Menu</nav><p>RAG combines retrieval &amp; generation.</p><p>Second paragraph.</p></body></html>',
  });
  await withFetcher(fetcher, async () => {
    const res = await postIngest({ sourceType: 'url', url: 'https://example.com/rag' });
    assert.equal(res.status, 201);
    const item = await res.json();
    assert.equal(item.title, 'What is RAG?');
    assert.equal(item.sourceType, 'url');
    assert.equal(item.sourceUrl, 'https://example.com/articles/rag', 'stores the final URL after redirects');
    assert.equal(item.content, 'RAG combines retrieval & generation.\n\nSecond paragraph.');
    assert.deepEqual(fetcher.calls, ['https://example.com/rag']);
  });
});

test('truncates very long pages to the content limit', async () => {
  const paragraph = `${'word '.repeat(199)}word`; // 999 chars
  const body = `<body>${`<p>${paragraph}</p>`.repeat(150)}</body>`; // ~150,000 chars of text
  await withFetcher(fakeUrlFetcher({ body }), async () => {
    const res = await postIngest({ sourceType: 'url', url: 'https://example.com/long' });
    assert.equal(res.status, 201);
    const item = await res.json();
    assert.ok(item.content.length <= INGEST_LIMITS.contentMaxLength);
    assert.ok(item.content.endsWith('word'), 'cut at a paragraph boundary');
  });
});

test('returns 422 when no readable text can be extracted', async () => {
  await withFetcher(fakeUrlFetcher({ body: '<html><body><nav>Menu only</nav></body></html>' }), async () => {
    const body = await expectError(await postIngest({ sourceType: 'url', url: 'https://example.com/empty' }), 422, 'EXTRACTION_FAILED');
    assert.equal(body.error.message, 'No readable text could be extracted from this page');
    assert.equal(body.error.details, undefined);
  });
});

test('explains that JavaScript-only pages cannot be read and suggests saving a note', async () => {
  const appShell = '<html><head><title>App</title><script src="/main.js"></script></head><body><div id="root"></div></body></html>';
  await withFetcher(fakeUrlFetcher({ body: appShell }), async () => {
    const body = await expectError(await postIngest({ sourceType: 'url', url: 'https://example.com/app' }), 422, 'EXTRACTION_FAILED');
    assert.equal(body.error.message, JAVASCRIPT_REQUIRED_MESSAGE);
    assert.match(body.error.message, /JavaScript.*save it as a note/s);
    assert.deepEqual(body.error.details, { reason: 'JAVASCRIPT_REQUIRED' });
  });
});

test('passes fetch errors through with their status', async () => {
  const unreachable = new AppError(502, 'URL_UNREACHABLE', 'Could not connect to the website');
  await withFetcher(fakeUrlFetcher(unreachable), async () => {
    await expectError(await postIngest({ sourceType: 'url', url: 'https://down.example.com' }), 502, 'URL_UNREACHABLE');
  });
});

test('the real fetcher refuses private addresses through the API', async () => {
  await withFetcher(createUrlFetcher(), async () => {
    await expectError(await postIngest({ sourceType: 'url', url: 'http://169.254.169.254/latest/meta-data/' }), 422, 'URL_NOT_ALLOWED');
    await expectError(await postIngest({ sourceType: 'url', url: 'http://localhost:3001/api/health' }), 422, 'URL_NOT_ALLOWED');
  });
});
