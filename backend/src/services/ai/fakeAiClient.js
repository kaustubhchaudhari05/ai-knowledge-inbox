/**
 * Offline AI client for tests and for running without an API key.
 *
 * Embeddings are deterministic "hashed bag of words" vectors: texts that share
 * words get similar vectors, so retrieval behaves sensibly in tests. A distinct
 * model name keeps fake vectors from ever being compared with real ones.
 *
 * Chat answers are scripted: by default the answer cites the first source
 * label ([S1], [S2], ...) found in the prompt, or says it has no answer.
 */
export const FAKE_EMBEDDING_MODEL = 'fake-embedding-v1';
export const FAKE_EMBEDDING_DIMENSIONS = 64;
export const FAKE_CHAT_MODEL = 'fake-chat-v1';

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

/** Default scripted answer: cites the first source label in the last message. */
export function defaultFakeChatReply(messages) {
  const label = messages.at(-1)?.content.match(/\[S\d+\]/)?.[0];
  return label ? `Fake answer based on the saved content ${label}.` : 'The saved content does not contain the answer.';
}

/**
 * @param options.chatReply string, or (messages) => string, used as the chat answer
 */
export function createFakeAiClient({ chatReply = defaultFakeChatReply } = {}) {
  const calls = [];
  return {
    provider: 'fake',
    embeddingModel: FAKE_EMBEDDING_MODEL,
    chatModel: FAKE_CHAT_MODEL,
    /** Inputs of every call, for test assertions. */
    calls,

    async embed(texts) {
      calls.push({ operation: 'embed', texts: [...texts] });
      return texts.map(fakeEmbedding);
    },

    async chat(messages) {
      calls.push({ operation: 'chat', messages: structuredClone(messages) });
      const text = typeof chatReply === 'function' ? chatReply(messages) : chatReply;
      return { text, finishReason: 'stop' };
    },
  };
}
