import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cosineSimilarity } from '../src/utils/cosineSimilarity.js';
import { fakeEmbedding } from '../src/services/ai/fakeAiClient.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} ≉ ${expected}`);

test('identical vectors have similarity 1', () => {
  close(cosineSimilarity([0.3, -0.2, 0.9], [0.3, -0.2, 0.9]), 1);
});

test('opposite vectors have similarity -1', () => {
  close(cosineSimilarity([1, 2, 3], [-1, -2, -3]), -1);
});

test('orthogonal vectors have similarity 0', () => {
  assert.equal(cosineSimilarity([1, 0, 0], [0, 1, 0]), 0);
});

test('a known value: [1,2,3]·[4,5,6] = 32 / (√14 · √77)', () => {
  close(cosineSimilarity([1, 2, 3], [4, 5, 6]), 32 / (Math.sqrt(14) * Math.sqrt(77)));
});

test('is independent of vector length (scale invariant) and symmetric', () => {
  const a = [0.5, -1.5, 2];
  const b = [3, 1, -0.25];
  const scaled = a.map((x) => x * 1000);
  close(cosineSimilarity(scaled, b), cosineSimilarity(a, b));
  assert.equal(cosineSimilarity(a, b), cosineSimilarity(b, a));
});

test('a zero vector gives 0 instead of NaN', () => {
  assert.equal(cosineSimilarity([0, 0, 0], [1, 2, 3]), 0);
  assert.equal(cosineSimilarity([1, 2, 3], [0, 0, 0]), 0);
});

test('the result never leaves [-1, 1] through rounding', () => {
  const v = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7];
  const result = cosineSimilarity(v, v.map((x) => x * 3));
  assert.ok(result <= 1 && result >= -1);
});

test('rejects non-arrays, empty vectors and mismatched lengths', () => {
  assert.throws(() => cosineSimilarity(null, [1]), TypeError);
  assert.throws(() => cosineSimilarity('1,2', [1, 2]), TypeError);
  assert.throws(() => cosineSimilarity([], []), RangeError);
  assert.throws(() => cosineSimilarity([1, 2], [1, 2, 3]), /equal length \(got 2 and 3\)/);
});

test('with fake embeddings, related text scores higher than unrelated text', () => {
  const question = fakeEmbedding('What is retrieval augmented generation?');
  const related = fakeEmbedding('Retrieval augmented generation combines search with an LLM.');
  const unrelated = fakeEmbedding('Bananas grow in tropical climates.');
  assert.ok(cosineSimilarity(question, related) > cosineSimilarity(question, unrelated));
});
