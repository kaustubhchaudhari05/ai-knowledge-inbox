// End-to-end RAG workflow through the HTTP API, with the fake AI client and a fake URL fetcher:
// ingest notes and a URL → list → ask → citations map to real chunks → delete → ask again.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, testConfig, fakeUrlFetcher } from './helpers/testServer.js';
import { createFakeAiClient, FAKE_EMBEDDING_MODEL } from '../src/services/ai/fakeAiClient.js';
import { NO_CONTENT_TEXT, NO_RELEVANT_CONTENT_TEXT } from '../src/services/queryService.js';
import { SNIPPET_MAX_LENGTH } from '../src/services/citationService.js';

const filler = (topic, n) =>
  Array.from({ length: n }, (_, i) => `${topic} paragraph ${i}. ${`More general ${topic} background sentence. `.repeat(10).trim()}`);

// A long page: several chunks, only one of them about cosine similarity.
const GUIDE_PARAGRAPHS = [
  ...filler('history', 6),
  'Vector search compares embeddings with cosine similarity. Cosine similarity measures the angle between two embedding vectors, so vector search finds passages whose embeddings point in the same direction as the question embedding.',
  ...filler('hardware', 6),
];
const GUIDE_PAGE = {
  finalUrl: 'https://docs.example.com/vector-search',
  body: `<html><head><title>Vector search guide</title></head><body><article>${GUIDE_PARAGRAPHS.map((p) => `<p>${p}</p>`).join('')}</article></body></html>`,
};

/** Fake model: cites the first two prompt sources in reverse order, to exercise renumbering. */
function citeSecondThenFirst(messages) {
  const labels = [...new Set(messages.at(-1).content.match(/\[S\d+\]/g) ?? [])];
  if (labels.length === 0) return "I couldn't find the answer in your saved content.";
  if (labels.length === 1) return `Only one source ${labels[0]}.`;
  return `Background ${labels[1]}. Main point ${labels[0]}.`;
}

let server;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function call(method, path, body) {
  const res = await fetch(`${server.baseUrl}/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function ask(question) {
  const res = await call('POST', '/query', { question });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
}

const callsOf = (operation) => server.aiClient.calls.filter((c) => c.operation === operation);
const count = (table) => server.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
const chunkRow = (chunkId) =>
  server.db
    .prepare('SELECT c.id, c.item_id AS itemId, c.content, i.title FROM chunks c JOIN items i ON i.id = c.item_id WHERE c.id = ?')
    .get(chunkId);

test('complete RAG workflow: ingest, list, ask with citations, delete, ask again', async () => {
  server = await startTestServer({
    config: testConfig({ SIMILARITY_THRESHOLD: '0' }), // fake vectors score low
    aiClient: createFakeAiClient({ chatReply: citeSecondThenFirst }),
    urlFetcher: fakeUrlFetcher(GUIDE_PAGE),
  });

  // 1. Nothing saved yet: fixed answer, no AI call at all.
  assert.deepEqual(await ask('How does vector search work?'), { answer: NO_CONTENT_TEXT, sources: [] });
  assert.equal(server.aiClient.calls.length, 0);

  // 2. Ingest two notes and a long URL page.
  const rag = (await call('POST', '/ingest', { sourceType: 'note', title: 'Learning RAG', content: 'RAG retrieves passages with vector search and then generates an answer.' })).body;
  const guide = (await call('POST', '/ingest', { sourceType: 'url', url: 'https://docs.example.com/vector-search' })).body;
  const garden = (await call('POST', '/ingest', { sourceType: 'note', title: 'Gardening', content: 'Tomatoes need sunlight, water and patience.' })).body;
  assert.equal(guide.title, 'Vector search guide');
  assert.ok(guide.chunkCount >= 3, `the guide should span several chunks, got ${guide.chunkCount}`);

  // Every chunk has exactly one vector of the configured model.
  assert.equal(count('chunks'), 1 + guide.chunkCount + 1);
  assert.equal(count('embeddings'), count('chunks'));
  assert.equal(server.db.prepare('SELECT COUNT(*) AS n FROM embeddings WHERE model = ?').get(FAKE_EMBEDDING_MODEL).n, count('chunks'));

  // 3. The list shows all three, newest first.
  const list = (await call('GET', '/items')).body;
  assert.deepEqual(list.map((i) => i.id), [garden.id, guide.id, rag.id]);

  // 4. Ask a question answered by one chunk in the middle of the guide.
  const embedCallsBefore = callsOf('embed').length;
  const answer = await ask('How does vector search use cosine similarity?');

  // The question was embedded once, with the same model, and the LLM was called once.
  assert.equal(callsOf('embed').length, embedCallsBefore + 1);
  assert.deepEqual(callsOf('embed').at(-1).texts, ['How does vector search use cosine similarity?']);
  assert.equal(callsOf('chat').length, 1);

  // The prompt holds at most TOP_K (5) sources, labelled in rank order, and the question.
  const prompt = callsOf('chat')[0].messages.at(-1).content;
  const promptLabels = [...new Set(prompt.match(/\[S\d+\]/g))];
  assert.ok(promptLabels.length >= 2 && promptLabels.length <= 5);
  assert.deepEqual(promptLabels, promptLabels.map((_, i) => `[S${i + 1}]`));
  assert.ok(prompt.includes('How does vector search use cosine similarity?'));

  // The model cited [S2] then [S1]; the response renumbers them [1] then [2].
  assert.match(answer.answer, /^Background \[1\]\. Main point \[2\]\.$/);
  assert.equal(answer.sources.length, 2);
  const [cited1, cited2] = answer.sources;

  // [2] (prompt S1) is the best match: the cosine similarity paragraph of the guide.
  assert.equal(cited2.itemId, guide.id);
  assert.equal(cited2.title, 'Vector search guide');
  assert.match(chunkRow(cited2.chunkId).content, /Cosine similarity measures the angle/);
  assert.ok(cited2.similarity >= cited1.similarity, 'prompt S1 ranks at least as high as S2');

  // Every citation maps to a real chunk of the item it names, with a snippet of that chunk.
  for (const source of answer.sources) {
    const row = chunkRow(source.chunkId);
    assert.ok(row, `chunk ${source.chunkId} exists`);
    assert.equal(row.itemId, source.itemId);
    assert.equal(row.title, source.title);
    assert.ok(source.snippet.length <= SNIPPET_MAX_LENGTH + 1);
    const snippetStart = source.snippet.replace(/…$/, '').slice(0, 60);
    assert.ok(row.content.replace(/\s+/g, ' ').startsWith(snippetStart), 'snippet comes from the start of the chunk');
    assert.ok(prompt.includes(row.content), 'the cited chunk was in the prompt');
  }

  // 5. Delete the guide: its chunks and vectors are gone and it is never cited again.
  assert.equal((await call('DELETE', `/items/${guide.id}`)).status, 204);
  assert.equal(count('chunks'), 2);
  assert.equal(count('embeddings'), 2);
  const afterDelete = await ask('How does vector search use cosine similarity?');
  assert.ok(afterDelete.sources.length > 0);
  assert.ok(afterDelete.sources.every((s) => s.itemId !== guide.id));
  assert.doesNotMatch(callsOf('chat').at(-1).messages.at(-1).content, /Vector search guide/);

  // 6. Delete the rest: back to "nothing saved", without calling the AI.
  await call('DELETE', `/items/${rag.id}`);
  await call('DELETE', `/items/${garden.id}`);
  const callsBefore = server.aiClient.calls.length;
  assert.deepEqual(await ask('How does vector search work?'), { answer: NO_CONTENT_TEXT, sources: [] });
  assert.equal(server.aiClient.calls.length, callsBefore);
  assert.deepEqual((await call('GET', '/items')).body, []);
});

test('a question below the similarity threshold gets the fixed answer without an LLM call', async () => {
  server = await startTestServer({ config: testConfig({ SIMILARITY_THRESHOLD: '0.99' }) });
  await call('POST', '/ingest', { sourceType: 'note', title: 'Gardening', content: 'Tomatoes need sunlight, water and patience.' });

  assert.deepEqual(await ask('Who won the 2018 World Cup?'), { answer: NO_RELEVANT_CONTENT_TEXT, sources: [] });
  assert.equal(callsOf('embed').length, 2); // the note's chunk + the question
  assert.equal(callsOf('chat').length, 0);
});

test('a failed question changes nothing, and the next question works', async () => {
  let fail = true;
  server = await startTestServer({
    config: testConfig({ SIMILARITY_THRESHOLD: '0' }),
    aiClient: createFakeAiClient({
      chatReply: (messages) => {
        if (fail) throw Object.assign(new Error('provider down'), { name: 'ProviderDown' });
        return `Answer ${messages.at(-1).content.match(/\[S1\]/)[0]}.`;
      },
    }),
  });
  await call('POST', '/ingest', { sourceType: 'note', title: 'Learning RAG', content: 'RAG retrieves passages and generates answers.' });
  const before = { items: count('items'), chunks: count('chunks'), embeddings: count('embeddings') };

  const failed = await call('POST', '/query', { question: 'What is RAG?' });
  assert.equal(failed.status, 500);
  assert.equal(failed.body.error.code, 'INTERNAL_ERROR');
  assert.doesNotMatch(JSON.stringify(failed.body), /provider down/);
  assert.deepEqual({ items: count('items'), chunks: count('chunks'), embeddings: count('embeddings') }, before);

  fail = false;
  const ok = await ask('What is RAG?');
  assert.equal(ok.answer, 'Answer [1].');
  assert.equal(ok.sources[0].title, 'Learning RAG');
});
