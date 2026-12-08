import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCitedAnswer, makeSnippet, SNIPPET_MAX_LENGTH } from '../src/services/citationService.js';
import { NO_ANSWER_TEXT } from '../src/services/promptBuilder.js';

function match(n, overrides = {}) {
  return { chunkId: 100 + n, itemId: 10 + n, chunkIndex: 0, title: `Item ${n}`, content: `Content of chunk ${n}.`, similarity: 0.9 - n / 10, ...overrides };
}
const MATCHES = [match(1), match(2), match(3)]; // S1, S2, S3

test('maps [S#] labels to the retrieved chunks and items', () => {
  const { answer, sources } = buildCitedAnswer('RAG combines retrieval and generation [S1].', MATCHES);
  assert.equal(answer, 'RAG combines retrieval and generation [1].');
  assert.deepEqual(sources, [{ itemId: 11, title: 'Item 1', chunkId: 101, snippet: 'Content of chunk 1.', similarity: 0.8 }]);
});

test('numbers sources in order of first mention and rewrites the labels', () => {
  const { answer, sources } = buildCitedAnswer('First [S3]. Second [S1]. Again [S3].', MATCHES);
  assert.equal(answer, 'First [1]. Second [2]. Again [1].');
  assert.deepEqual(sources.map((s) => s.chunkId), [103, 101]);
});

test('only cited chunks become sources', () => {
  const { sources } = buildCitedAnswer('Only this [S2].', MATCHES);
  assert.deepEqual(sources.map((s) => s.chunkId), [102]);
});

test('handles grouped, adjacent, lower-case and duplicate labels', () => {
  assert.equal(buildCitedAnswer('A [S1, S2].', MATCHES).answer, 'A [1, 2].');
  assert.equal(buildCitedAnswer('A [S2][S1].', MATCHES).answer, 'A [1][2].');
  assert.equal(buildCitedAnswer('A [s1; S1].', MATCHES).answer, 'A [1].');
});

test('removes labels that match no retrieved chunk', () => {
  const result = buildCitedAnswer('Invented [S9]. Real [S2]. Mixed [S7, S1].', MATCHES);
  assert.equal(result.answer, 'Invented. Real [1]. Mixed [2].');
  assert.deepEqual(result.sources.map((s) => s.chunkId), [102, 101]);
  assert.equal(buildCitedAnswer('Zero [S0].', MATCHES).answer, 'Zero.');
});

test('every citation number in the answer points to a source', () => {
  const { answer, sources } = buildCitedAnswer('X [S3] y [S9] z [S1, S2] w [S2].', MATCHES);
  const numbers = [...answer.matchAll(/\d+/g)].map((m) => Number(m[0]));
  assert.ok(numbers.every((n) => n >= 1 && n <= sources.length));
  assert.equal(new Set(numbers).size, sources.length, 'every source is cited');
});

test('the "no answer" reply has no sources', () => {
  assert.deepEqual(buildCitedAnswer(NO_ANSWER_TEXT, MATCHES), { answer: NO_ANSWER_TEXT, sources: [] });
});

test('an answer without any label lists all retrieved chunks as sources', () => {
  const { answer, sources } = buildCitedAnswer('An answer that forgot to cite.', MATCHES);
  assert.equal(answer, 'An answer that forgot to cite.');
  assert.deepEqual(sources.map((s) => s.chunkId), [101, 102, 103]);
});

test('text that only looks like a label is left alone', () => {
  assert.equal(buildCitedAnswer('Array [1] and [Source] and S1 [S1].', MATCHES).answer, 'Array [1] and [Source] and S1 [1].');
});

test('similarity is rounded to 4 decimals', () => {
  const { sources } = buildCitedAnswer('[S1]', [match(1, { similarity: 0.876543219 })]);
  assert.equal(sources[0].similarity, 0.8765);
});

test('snippets are single-line and cut at a word boundary', () => {
  assert.equal(makeSnippet('Line one\n\nline   two'), 'Line one line two');
  const long = 'word '.repeat(200);
  const snippet = makeSnippet(long);
  assert.ok(snippet.length <= SNIPPET_MAX_LENGTH);
  assert.ok(snippet.endsWith('word…'));
  const noSpaces = 'x'.repeat(500);
  assert.equal(makeSnippet(noSpaces).length, SNIPPET_MAX_LENGTH);
});
