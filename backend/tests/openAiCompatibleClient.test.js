import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createOpenAiCompatibleClient } from '../src/services/ai/openAiCompatibleClient.js';
import { createAiClient } from '../src/services/ai/aiClient.js';
import { loadConfig } from '../src/config/env.js';
import { createLogger, silentLogger } from '../src/utils/logger.js';

// A local mock of the OpenAI-compatible embeddings endpoint: the real SDK code
// path is exercised without any network access.
const API_KEY = 'test-key-not-real-123';
let server;
let baseUrl;
let requests;
let respond; // (body, req, res) => void, set per test
const openSockets = new Set();

function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

function embeddingsFor(inputs, { reverse = false, dimensions = 3 } = {}) {
  const data = inputs.map((text, index) => ({
    object: 'embedding',
    index,
    embedding: Array.from({ length: dimensions }, (_, d) => text.length + index + d / 10),
  }));
  return { object: 'list', model: 'test-model', data: reverse ? data.reverse() : data, usage: { prompt_tokens: 1, total_tokens: 1 } };
}

before(async () => {
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      requests.push({ method: req.method, url: req.url, headers: req.headers, body });
      respond(body, req, res);
    });
  });
  server.on('connection', (socket) => {
    openSockets.add(socket);
    socket.on('close', () => openSockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/v1/`;
});

after(async () => {
  for (const socket of openSockets) socket.destroy();
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  requests = [];
  respond = (body, req, res) => sendJson(res, 200, embeddingsFor(body.input));
});

function client(options = {}) {
  return createOpenAiCompatibleClient({
    apiKey: API_KEY,
    baseUrl,
    embeddingModel: 'test-model',
    chatModel: 'test-chat-model',
    logger: silentLogger,
    maxRetries: 0,
    ...options,
  });
}

async function rejectsWith(promise, status, code) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.code, code);
    assert.equal(err.status, status);
    return true;
  });
}

test('sends the model, inputs, float encoding and bearer key to /embeddings', async () => {
  const vectors = await client().embed(['hello', 'world!']);
  assert.equal(vectors.length, 2);
  assert.equal(requests.length, 1);
  const [request] = requests;
  assert.equal(request.method, 'POST');
  assert.equal(request.url, '/v1/embeddings');
  assert.equal(request.headers.authorization, `Bearer ${API_KEY}`);
  assert.deepEqual(request.body, { model: 'test-model', input: ['hello', 'world!'], encoding_format: 'float' });
});

test('returns vectors in input order even if the provider reorders them', async () => {
  respond = (body, req, res) => sendJson(res, 200, embeddingsFor(body.input, { reverse: true }));
  const vectors = await client().embed(['a', 'bbb', 'cc']);
  assert.deepEqual(vectors.map((v) => v[0]), [1 + 0, 3 + 1, 2 + 2]);
});

test('splits large inputs into batches', async () => {
  const texts = Array.from({ length: 7 }, (_, i) => `text ${i}`);
  const vectors = await client({ embeddingBatchSize: 3 }).embed(texts);
  assert.equal(vectors.length, 7);
  assert.deepEqual(requests.map((r) => r.body.input.length), [3, 3, 1]);
});

test('makes no request for an empty input list', async () => {
  assert.deepEqual(await client().embed([]), []);
  assert.equal(requests.length, 0);
});

test('maps a rate limit to 429 with retry-after', async () => {
  respond = (body, req, res) => sendJson(res, 429, { error: { message: 'quota' } }, { 'retry-after': '12' });
  await assert.rejects(client().embed(['x']), (err) => {
    assert.equal(err.status, 429);
    assert.equal(err.code, 'AI_RATE_LIMITED');
    assert.deepEqual(err.details, { retryAfterSeconds: 12 });
    return true;
  });
});

test('maps provider errors to safe API errors', async () => {
  respond = (body, req, res) => sendJson(res, 401, { error: { message: `bad key ${API_KEY}` } });
  await assert.rejects(client().embed(['x']), (err) => {
    assert.equal(err.code, 'AI_AUTH_FAILED');
    assert.equal(err.status, 502);
    assert.ok(!err.message.includes(API_KEY), 'provider message is not passed through');
    return true;
  });

  respond = (body, req, res) => sendJson(res, 404, { error: { message: 'model not found' } });
  await rejectsWith(client().embed(['x']), 502, 'AI_REQUEST_REJECTED');

  respond = (body, req, res) => sendJson(res, 500, { error: { message: 'boom' } });
  await rejectsWith(client().embed(['x']), 502, 'AI_PROVIDER_ERROR');
});

test('retries transient provider errors before giving up', async () => {
  let attempts = 0;
  respond = (body, req, res) => {
    attempts += 1;
    if (attempts < 2) return sendJson(res, 503, { error: { message: 'busy' } });
    return sendJson(res, 200, embeddingsFor(body.input));
  };
  const vectors = await client({ maxRetries: 2 }).embed(['x']);
  assert.equal(vectors.length, 1);
  assert.equal(attempts, 2);
});

test('rejects malformed responses', async () => {
  respond = (body, req, res) => sendJson(res, 200, embeddingsFor(body.input.slice(1)));
  await rejectsWith(client().embed(['a', 'b']), 502, 'AI_INVALID_RESPONSE');

  respond = (body, req, res) => sendJson(res, 200, { data: [{ index: 0, embedding: ['x'] }] });
  await rejectsWith(client().embed(['a']), 502, 'AI_INVALID_RESPONSE');

  let call = 0;
  respond = (body, req, res) => sendJson(res, 200, embeddingsFor(body.input, { dimensions: call++ === 0 ? 3 : 4 }));
  await rejectsWith(client({ embeddingBatchSize: 1 }).embed(['a', 'b']), 502, 'AI_INVALID_RESPONSE');
});

test('maps timeouts and unreachable providers', async () => {
  respond = () => {}; // never answers
  await rejectsWith(client({ timeoutMs: 200 }).embed(['x']), 504, 'AI_TIMEOUT');

  const unreachable = createOpenAiCompatibleClient({
    apiKey: API_KEY,
    baseUrl: 'http://127.0.0.1:9/v1/', // nothing listens on the discard port
    embeddingModel: 'test-model',
    logger: silentLogger,
    maxRetries: 0,
  });
  await rejectsWith(unreachable.embed(['x']), 503, 'AI_UNAVAILABLE');
});

test('logs requests without input text or the API key', async () => {
  const lines = [];
  const logger = createLogger({ write: (line) => lines.push(line) });
  await client({ logger }).embed(['secret note text']);
  respond = (body, req, res) => sendJson(res, 500, { error: { message: 'boom' } });
  await assert.rejects(client({ logger }).embed(['secret note text']));

  const output = lines.join('\n');
  assert.ok(!output.includes('secret note text'));
  assert.ok(!output.includes(API_KEY));
  const [success, failure] = lines.map((line) => JSON.parse(line));
  assert.equal(success.outcome, 'success');
  assert.equal(success.dimensions, 3);
  assert.equal(failure.outcome, 'failure');
  assert.equal(failure.errorCode, 'AI_PROVIDER_ERROR');
});

test('createAiClient picks the client from AI_PROVIDER', () => {
  assert.equal(createAiClient(loadConfig({ AI_PROVIDER: 'fake' }), silentLogger).provider, 'fake');
  const real = createAiClient(loadConfig({ AI_API_KEY: API_KEY, EMBEDDING_MODEL: 'm', CHAT_MODEL: 'c' }), silentLogger);
  assert.equal(real.provider, 'openai-compatible');
  assert.equal(real.embeddingModel, 'm');
  assert.equal(real.chatModel, 'c');
});

// --- Chat completions ------------------------------------------------------------

function chatCompletion(content, finishReason = 'stop') {
  return {
    id: 'chatcmpl-test',
    object: 'chat.completion',
    created: 0,
    model: 'test-chat-model',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: finishReason }],
    usage: { prompt_tokens: 120, completion_tokens: 15, total_tokens: 135 },
  };
}

const MESSAGES = [
  { role: 'system', content: 'Answer from the sources.' },
  { role: 'user', content: 'Sources: [S1] private note text\n\nQuestion: what?' },
];

test('chat sends the model, messages and a low temperature to /chat/completions', async () => {
  respond = (body, req, res) => sendJson(res, 200, chatCompletion('  The answer [S1].  '));
  const answer = await client().chat(MESSAGES);

  assert.deepEqual(answer, { text: 'The answer [S1].', finishReason: 'stop' });
  const [request] = requests;
  assert.equal(request.url, '/v1/chat/completions');
  assert.equal(request.headers.authorization, `Bearer ${API_KEY}`);
  assert.equal(request.body.model, 'test-chat-model');
  assert.deepEqual(request.body.messages, MESSAGES);
  assert.equal(request.body.temperature, 0.2);
});

test('chat rejects an empty or missing answer', async () => {
  for (const body of [chatCompletion('   ', 'length'), chatCompletion(null, 'content_filter'), { choices: [] }]) {
    respond = (b, req, res) => sendJson(res, 200, body);
    await rejectsWith(client().chat(MESSAGES), 502, 'AI_INVALID_RESPONSE');
  }
});

test('chat maps provider errors like embeddings do', async () => {
  respond = (body, req, res) => sendJson(res, 429, { error: { message: 'quota' } }, { 'retry-after': '7' });
  await rejectsWith(client().chat(MESSAGES), 429, 'AI_RATE_LIMITED');
  respond = (body, req, res) => sendJson(res, 404, { error: { message: 'model not found' } });
  await rejectsWith(client().chat(MESSAGES), 502, 'AI_REQUEST_REJECTED');
  respond = (body, req, res) => sendJson(res, 503, { error: { message: 'overloaded' } });
  await rejectsWith(client().chat(MESSAGES), 502, 'AI_PROVIDER_ERROR');
});

test('chat logs token usage but never the messages or the answer', async () => {
  const lines = [];
  const logger = createLogger({ write: (line) => lines.push(line) });
  respond = (body, req, res) => sendJson(res, 200, chatCompletion('secret answer text'));
  await client({ logger }).chat(MESSAGES);

  const output = lines.join('\n');
  assert.ok(!output.includes('private note text'));
  assert.ok(!output.includes('secret answer text'));
  assert.ok(!output.includes(API_KEY));
  const entry = JSON.parse(lines[0]);
  assert.equal(entry.operation, 'chat');
  assert.equal(entry.model, 'test-chat-model');
  assert.equal(entry.messageCount, 2);
  assert.equal(entry.promptTokens, 120);
  assert.equal(entry.completionTokens, 15);
  assert.equal(entry.finishReason, 'stop');
  assert.equal(entry.outcome, 'success');
});

test('log lines carry the request id of the API request that made the AI call', async () => {
  const lines = [];
  const logger = createLogger({ write: (line) => lines.push(JSON.parse(line)) });
  await client({ logger, embeddingBatchSize: 1 }).embed(['a', 'b'], { requestId: 'req-embed' });
  await client({ logger }).embed(['c']); // without a request id (e.g. scripts)
  respond = (body, req, res) => sendJson(res, 200, chatCompletion('An answer.'));
  await client({ logger }).chat(MESSAGES, { requestId: 'req-chat' });

  const aiLines = lines.filter((line) => line.message === 'ai request');
  assert.deepEqual(
    aiLines.map((line) => [line.operation, line.requestId]),
    [['embed', 'req-embed'], ['embed', 'req-embed'], ['embed', undefined], ['chat', 'req-chat']],
  );
});
