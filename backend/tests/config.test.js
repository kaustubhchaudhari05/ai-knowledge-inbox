import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, describeConfig, ConfigError } from '../src/config/env.js';

test('uses defaults with the fake provider', () => {
  const config = loadConfig({ AI_PROVIDER: 'fake' });
  assert.equal(config.port, 3001);
  assert.equal(config.retrieval.topK, 5);
  assert.equal(config.retrieval.similarityThreshold, 0.5);
  assert.equal(config.ai.embeddingModel, 'gemini-embedding-001');
  assert.deepEqual(config.corsOrigins, ['http://localhost:5173']);
});

test('requires an API key for the real provider', () => {
  assert.throws(() => loadConfig({}), (err) => err instanceof ConfigError && /AI_API_KEY is required/.test(err.message));
});

test('reports every invalid value at once', () => {
  assert.throws(
    () => loadConfig({ AI_PROVIDER: 'fake', PORT: 'abc', TOP_K: '0', SIMILARITY_THRESHOLD: '2', AI_BASE_URL: 'ftp://x' }),
    (err) => err instanceof ConfigError && err.problems.length === 4,
  );
});

test('rejects an unknown provider', () => {
  assert.throws(() => loadConfig({ AI_PROVIDER: 'other' }), /AI_PROVIDER must be one of/);
});

test('never exposes the API key when serialised or described', () => {
  const secret = 'sk-test-secret-value';
  const config = loadConfig({ AI_API_KEY: secret });
  assert.equal(config.ai.apiKey, secret);
  assert.ok(!JSON.stringify(config).includes(secret));
  assert.ok(!JSON.stringify(describeConfig(config)).includes(secret));
});

test('config is immutable', () => {
  const config = loadConfig({ AI_PROVIDER: 'fake' });
  assert.throws(() => {
    config.retrieval.topK = 99;
  }, TypeError);
});

test('parses a comma-separated CORS origin list', () => {
  const config = loadConfig({ AI_PROVIDER: 'fake', CORS_ORIGIN: 'http://a.test, http://b.test' });
  assert.deepEqual(config.corsOrigins, ['http://a.test', 'http://b.test']);
});
