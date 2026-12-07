/**
 * Offline AI client for tests and for running without an API key.
 *
 * Embeddings are deterministic "hashed bag of words" vectors: texts that share
 * words get similar vectors, so retrieval behaves sensibly in tests. A distinct
 * model name keeps fake vectors from ever being compared with real ones.
 */
export const FAKE_EMBEDDING_MODEL = 'fake-embedding-v1';
export const FAKE_EMBEDDING_DIMENSIONS = 64;

/** 32-bit FNV-1a hash. */
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function fakeEmbedding(text) {
  const vector = new Array(FAKE_EMBEDDING_DIMENSIONS).fill(0);
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  for (const word of words) {
    const h = hash(word);
    vector[h % FAKE_EMBEDDING_DIMENSIONS] += (h >>> 31) === 1 ? 1 : -1;
  }
  const norm = Math.hypot(...vector);
  if (norm === 0) {
    vector[0] = 1; // no words: still a valid unit vector
    return vector;
  }
  return vector.map((value) => value / norm);
}

export function createFakeAiClient() {
  const calls = [];
  return {
    provider: 'fake',
    embeddingModel: FAKE_EMBEDDING_MODEL,
    /** Inputs of every embed() call, for test assertions. */
    calls,

    async embed(texts) {
      calls.push({ operation: 'embed', texts: [...texts] });
      return texts.map(fakeEmbedding);
    },
  };
}
