import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunkText, estimateTokens, CHUNKING_DEFAULTS } from '../src/services/chunkingService.js';

const MAX_CHARS = CHUNKING_DEFAULTS.chunkSizeTokens * CHUNKING_DEFAULTS.charsPerToken; // 2000
const OVERLAP_CHARS = CHUNKING_DEFAULTS.overlapTokens * CHUNKING_DEFAULTS.charsPerToken; // 400

// Text builders with unique words (w0, w1, ...) so word positions can be checked.
let nextWord = 0;
function sentence(wordCount) {
  const words = Array.from({ length: wordCount }, () => `w${nextWord++}`);
  return `${words.join(' ')}.`;
}
function paragraph(sentenceCount, wordsPerSentence = 10) {
  return Array.from({ length: sentenceCount }, () => sentence(wordsPerSentence)).join(' ');
}
function words(text) {
  return text.split(/\s+/).filter(Boolean);
}

/**
 * Checks that chunks are contiguous windows over the original words, in order,
 * covering everything: no text lost, nothing reordered.
 */
function assertCoversInOrder(original, chunks) {
  const all = words(original);
  let previousEnd = 0;
  chunks.forEach(({ content }, index) => {
    const chunkWords = words(content);
    const start = all.indexOf(chunkWords[0], index === 0 ? 0 : Math.max(0, previousEnd - chunkWords.length));
    assert.ok(start >= 0, `chunk ${index} starts with a known word`);
    assert.deepEqual(chunkWords, all.slice(start, start + chunkWords.length), `chunk ${index} is a contiguous window`);
    assert.ok(start <= previousEnd, `no gap before chunk ${index}`);
    if (index === 0) assert.equal(start, 0);
    previousEnd = start + chunkWords.length;
  });
  assert.equal(previousEnd, all.length, 'last chunk reaches the end');
}

function assertValidChunks(chunks) {
  chunks.forEach((chunk, index) => {
    assert.equal(chunk.chunkIndex, index);
    assert.ok(chunk.content.trim().length > 0, 'no empty chunks');
    assert.equal(chunk.content, chunk.content.trim(), 'no surrounding whitespace');
    assert.ok(chunk.content.length <= MAX_CHARS, `chunk ${index} is ${chunk.content.length} chars`);
  });
}

test('estimateTokens uses ~4 characters per token', () => {
  assert.equal(estimateTokens(''), 0);
  assert.equal(estimateTokens('abcd'), 1);
  assert.equal(estimateTokens('abcde'), 2);
});

test('returns no chunks for empty or whitespace-only text', () => {
  assert.deepEqual(chunkText(''), []);
  assert.deepEqual(chunkText(' \n\n \t '), []);
  assert.deepEqual(chunkText(undefined), []);
});

test('short text becomes a single chunk with paragraphs intact', () => {
  const text = 'First paragraph.\n\nSecond paragraph\nwith a line break.';
  assert.deepEqual(chunkText(text), [{ chunkIndex: 0, content: text }]);
});

test('normalises extra blank lines and Windows line endings between paragraphs', () => {
  assert.deepEqual(chunkText('A.\r\n\r\n\r\n  \r\nB.'), [{ chunkIndex: 0, content: 'A.\n\nB.' }]);
});

test('splits long text into ordered chunks within the size limit, covering all text', () => {
  const text = Array.from({ length: 30 }, () => paragraph(4)).join('\n\n'); // ~30 x 300 chars
  const chunks = chunkText(text);
  assert.ok(chunks.length > 3);
  assertValidChunks(chunks);
  assertCoversInOrder(text, chunks);
});

test('keeps paragraphs whole when they fit', () => {
  const paragraphs = Array.from({ length: 20 }, () => paragraph(3));
  const chunks = chunkText(paragraphs.join('\n\n'));
  for (const { content } of chunks) {
    const [first, ...rest] = content.split('\n\n');
    // The first part may be the overlap: the end of a paragraph from the previous chunk.
    assert.ok(paragraphs.some((p) => p.endsWith(first)), 'the first part is a paragraph or the end of one');
    for (const part of rest) {
      assert.ok(paragraphs.includes(part), 'every following part is a whole paragraph');
    }
  }
});

function overlapLength(previous, current) {
  for (let length = Math.min(previous.length, current.length); length > 0; length -= 1) {
    if (previous.endsWith(current.slice(0, length))) return length;
  }
  return 0;
}

test('overlap stays substantial when a chunk ends with a short heading after a long paragraph', () => {
  // Long paragraphs each followed by a short heading: whole units alone would
  // carry over only the heading.
  const text = Array.from({ length: 8 }, (_, i) => `${paragraph(6)}\n\nHeading ${i}`).join('\n\n');
  const chunks = chunkText(text);
  assertValidChunks(chunks);
  assertCoversInOrder(text, chunks);
  for (let i = 1; i < chunks.length; i += 1) {
    const overlap = overlapLength(chunks[i - 1].content, chunks[i].content);
    assert.ok(overlap >= OVERLAP_CHARS / 2, `chunk ${i} overlap of ${overlap} chars is substantial`);
    assert.ok(overlap <= OVERLAP_CHARS, `chunk ${i} overlap of ${overlap} chars stays within the budget`);
  }
});

test('consecutive chunks overlap by about 100 tokens', () => {
  const text = Array.from({ length: 40 }, () => paragraph(1, 12)).join('\n\n'); // short paragraphs
  const chunks = chunkText(text);
  for (let i = 1; i < chunks.length; i += 1) {
    const overlap = overlapLength(chunks[i - 1].content, chunks[i].content);
    assert.ok(overlap > 0, `chunk ${i} starts with the end of chunk ${i - 1}`);
    assert.ok(overlap <= OVERLAP_CHARS, `overlap of ${overlap} chars stays within the budget`);
    assert.ok(overlap >= OVERLAP_CHARS / 2, `overlap of ${overlap} chars is substantial`);
  }
});

test('splits an oversized paragraph at sentence boundaries', () => {
  const text = paragraph(40); // one ~3,000-char paragraph of 10-word sentences
  const chunks = chunkText(text);
  assert.ok(chunks.length >= 2);
  assertValidChunks(chunks);
  assertCoversInOrder(text, chunks);
  for (const { content } of chunks) assert.ok(content.endsWith('.'), 'chunks end at a sentence boundary');
});

test('splits a sentence without punctuation by words', () => {
  const text = Array.from({ length: 1000 }, (_, i) => `word${i}`).join(' '); // ~8,900 chars, no "."
  const chunks = chunkText(text);
  assertValidChunks(chunks);
  assertCoversInOrder(text, chunks);
});

test('cuts a single huge "word" into slices', () => {
  const huge = 'x'.repeat(5000);
  const chunks = chunkText(`Intro.\n\n${huge}\n\nOutro.`);
  assertValidChunks(chunks);
  const joined = chunks.map((c) => c.content).join('');
  assert.ok(joined.includes('Intro.') && joined.includes('Outro.'));
  assert.ok((joined.match(/x/g) ?? []).length >= 5000, 'no characters of the long word are lost');
});

test('supports custom sizes and zero overlap', () => {
  const text = Array.from({ length: 10 }, () => paragraph(1, 5)).join('\n\n');
  const chunks = chunkText(text, { chunkSizeTokens: 30, overlapTokens: 0 });
  assertValidChunks(chunks.map((c) => ({ ...c }))); // within default limit too
  for (const { content } of chunks) assert.ok(content.length <= 120);
  // Without overlap the chunks partition the text exactly.
  assert.deepEqual(words(chunks.map((c) => c.content).join(' ')), words(text));
});

test('rejects invalid options', () => {
  assert.throws(() => chunkText('x', { chunkSizeTokens: 0 }), RangeError);
  assert.throws(() => chunkText('x', { chunkSizeTokens: 100, overlapTokens: 100 }), RangeError);
  assert.throws(() => chunkText('x', { overlapTokens: -1 }), RangeError);
});

test('is deterministic', () => {
  const text = Array.from({ length: 15 }, () => paragraph(5)).join('\n\n');
  assert.deepEqual(chunkText(text), chunkText(text));
});
