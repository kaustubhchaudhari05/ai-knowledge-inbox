// Structured logging: request lines (error code, aborted requests), request ids on AI calls,
// and a logger that never throws.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, testConfig } from './helpers/testServer.js';
import { createLogger } from '../src/utils/logger.js';
import { createFakeAiClient } from '../src/services/ai/fakeAiClient.js';

let server;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

/** A logger that keeps parsed entries in memory. */
function memoryLogger() {
  const entries = [];
  const logger = createLogger({ level: 'debug', write: (line) => entries.push(JSON.parse(line)) });
  return { logger, entries };
}

async function post(path, body, options = {}) {
  return fetch(`${server.baseUrl}/api${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    ...options,
  });
}

/** Waits until `predicate` holds (log lines are written when the response finishes). */
async function eventually(predicate, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) assert.fail('condition not met in time');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test("'request completed' includes the error code for failed requests only", async () => {
  const { logger, entries } = memoryLogger();
  server = await startTestServer({ logger });

  const failed = await post('/ingest', { sourceType: 'note', title: ' ', content: 'x' });
  const ok = await fetch(`${server.baseUrl}/api/health`);
  const requestLines = () => entries.filter((e) => e.message === 'request completed');
  await eventually(() => requestLines().length === 2);

  const [failedLine, okLine] = requestLines();
  assert.equal(failedLine.requestId, failed.headers.get('x-request-id'));
  assert.equal(failedLine.level, 'warn');
  assert.equal(failedLine.status, 422);
  assert.equal(failedLine.errorCode, 'EMPTY_CONTENT');
  assert.equal(failedLine.path, '/api/ingest');
  assert.equal(typeof failedLine.durationMs, 'number');

  assert.equal(okLine.requestId, ok.headers.get('x-request-id'));
  assert.equal(okLine.level, 'info');
  assert.equal(okLine.status, 200);
  assert.ok(!('errorCode' in okLine));
});

test("a request the client abandons is logged as 'request aborted'", async () => {
  const { logger, entries } = memoryLogger();
  let releaseFetch;
  const slowFetcher = {
    fetchPage: () => new Promise((resolve, reject) => {
      releaseFetch = () => reject(new Error('released'));
    }),
  };
  server = await startTestServer({ logger, urlFetcher: slowFetcher });

  const controller = new AbortController();
  const pending = post('/ingest', { sourceType: 'url', url: 'https://slow.example.com' }, { signal: controller.signal });
  await eventually(() => releaseFetch !== undefined); // the server is now fetching the page
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });

  await eventually(() => entries.some((e) => e.message === 'request aborted'));
  const aborted = entries.find((e) => e.message === 'request aborted');
  assert.equal(aborted.level, 'warn');
  assert.equal(aborted.method, 'POST');
  assert.equal(aborted.path, '/api/ingest');
  assert.match(aborted.requestId, /^[0-9a-f-]{36}$/);
  assert.ok(!entries.some((e) => e.message === 'request completed' && e.requestId === aborted.requestId));

  releaseFetch(); // let the handler finish
});

test('AI calls receive the request id of the API request', async () => {
  // A spy around the fake client that records the options of every call.
  const fake = createFakeAiClient();
  const options = [];
  const aiClient = {
    ...fake,
    embed: (texts, opts) => {
      options.push({ operation: 'embed', ...opts });
      return fake.embed(texts, opts);
    },
    chat: (messages, opts) => {
      options.push({ operation: 'chat', ...opts });
      return fake.chat(messages, opts);
    },
  };
  server = await startTestServer({ config: testConfig({ SIMILARITY_THRESHOLD: '0' }), aiClient });

  const ingest = await post('/ingest', { sourceType: 'note', title: 'RAG', content: 'RAG retrieves and generates.' });
  const query = await post('/query', { question: 'What does RAG do?' });
  assert.equal(ingest.status, 201);
  assert.equal(query.status, 200);

  const ingestId = ingest.headers.get('x-request-id');
  const queryId = query.headers.get('x-request-id');
  assert.deepEqual(options, [
    { operation: 'embed', requestId: ingestId },
    { operation: 'embed', requestId: queryId },
    { operation: 'chat', requestId: queryId },
  ]);
});

test('the logger never throws on fields JSON cannot represent', () => {
  const lines = [];
  const logger = createLogger({ write: (line) => lines.push(JSON.parse(line)) });
  const circular = {};
  circular.self = circular;

  assert.doesNotThrow(() => logger.info('with bigint', { requestId: 'r1', size: 10n }));
  assert.doesNotThrow(() => logger.warn('with cycle', { data: circular }));

  assert.equal(lines.length, 2);
  assert.equal(lines[0].message, 'with bigint');
  assert.equal(lines[0].level, 'info');
  assert.match(lines[0].logError, /could not be serialised/);
  assert.ok(!('size' in lines[0]));
  assert.equal(lines[1].message, 'with cycle');
});

test('log levels below the configured level are skipped', () => {
  const lines = [];
  const logger = createLogger({ level: 'warn', write: (line) => lines.push(JSON.parse(line)) });
  logger.debug('d');
  logger.info('i');
  logger.warn('w');
  logger.error('e');
  assert.deepEqual(lines.map((l) => l.message), ['w', 'e']);
});
