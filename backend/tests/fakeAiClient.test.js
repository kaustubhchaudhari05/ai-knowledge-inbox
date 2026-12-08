import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeAiClient, fakeEmbedding, FAKE_EMBEDDING_DIMENSIONS, FAKE_EMBEDDING_MODEL, FAKE_CHAT_MODEL } from '../src/services/ai/fakeAiClient.js';

function cosine(a, b) {
  return a.reduce((sum, value, i) => sum + value * b[i], 0) / (Math.hypot(...a) * Math.hypot(...b));
}

test('returns deterministic unit vectors of fixed dimension', () => {
  const vector = fakeEmbedding('Retrieval augmented generation');
  assert.equal(vector.length, FAKE_EMBEDDING_DIMENSIONS);
  assert.ok(Math.abs(Math.hypot(...vector) - 1) < 1e-9);
  assert.deepEqual(fakeEmbedding('Retrieval augmented generation'), vector);
});

test('texts sharing words are more similar than unrelated texts', () => {
  const question = fakeEmbedding('What is retrieval augmented generation?');
  const related = fakeEmbedding('Retrieval augmented generation combines search with an LLM.');
  const unrelated = fakeEmbedding('My favourite pasta recipe uses garlic and basil.');
  assert.ok(cosine(question, related) > cosine(question, unrelated));
});

test('is case-insensitive and ignores punctuation', () => {
  assert.deepEqual(fakeEmbedding('Hello, World!'), fakeEmbedding('hello world'));
});

test('text without words still gets a valid vector', () => {
  const vector = fakeEmbedding('   !!! ');
  assert.equal(vector.length, FAKE_EMBEDDING_DIMENSIONS);
  assert.equal(Math.hypot(...vector), 1);
});

test('the client embeds in order, records calls and uses its own model name', async () => {
  const client = createFakeAiClient();
  const vectors = await client.embed(['alpha', 'beta']);
  assert.deepEqual(vectors, [fakeEmbedding('alpha'), fakeEmbedding('beta')]);
  assert.deepEqual(client.calls, [{ operation: 'embed', texts: ['alpha', 'beta'] }]);
  assert.equal(client.embeddingModel, FAKE_EMBEDDING_MODEL);
  assert.equal(client.provider, 'fake');
  assert.deepEqual(await client.embed([]), []);
});

test('chat returns a deterministic answer citing the first source label', async () => {
  const client = createFakeAiClient();
  const messages = [{ role: 'system', content: 'rules' }, { role: 'user', content: 'Sources: [S2] x [S1] y\nQuestion: q' }];
  assert.equal(client.chatModel, FAKE_CHAT_MODEL);
  assert.deepEqual(await client.chat(messages), { text: 'Fake answer based on the saved content [S2].', finishReason: 'stop' });
  assert.deepEqual(client.calls, [{ operation: 'chat', messages }]);
});

test('chat says it has no answer when the prompt has no sources', async () => {
  const { text } = await createFakeAiClient().chat([{ role: 'user', content: 'Question only' }]);
  assert.equal(text, 'The saved content does not contain the answer.');
});

test('chat answers can be scripted with a string or a function', async () => {
  assert.equal((await createFakeAiClient({ chatReply: 'Fixed.' }).chat([])).text, 'Fixed.');
  const echo = createFakeAiClient({ chatReply: (messages) => `${messages.length} messages` });
  assert.equal((await echo.chat([{ role: 'user', content: 'a' }])).text, '1 messages');
});
