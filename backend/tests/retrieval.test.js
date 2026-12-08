import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/config/database.js';
import { createItemRepository } from '../src/repositories/itemRepository.js';
import { createChunkRepository } from '../src/repositories/chunkRepository.js';
import { createEmbeddingRepository } from '../src/repositories/embeddingRepository.js';
import { createIngestionService } from '../src/services/ingestionService.js';
import { createEmbeddingService } from '../src/services/embeddingService.js';
import { createRetrievalService, rankBySimilarity } from '../src/services/retrievalService.js';
import { createFakeAiClient, fakeEmbedding, FAKE_EMBEDDING_MODEL } from '../src/services/ai/fakeAiClient.js';
import { cosineSimilarity } from '../src/utils/cosineSimilarity.js';
import { silentLogger } from '../src/utils/logger.js';

// --- rankBySimilarity (pure) ---------------------------------------------------

test('ranks by similarity descending and keeps only the top K', () => {
  const query = [1, 0];
  const candidates = [
    { chunkId: 1, vector: [0, 1] }, // 0
    { chunkId: 2, vector: [1, 0] }, // 1
    { chunkId: 3, vector: [1, 1] }, // 0.707
    { chunkId: 4, vector: [1, 0.2] }, // 0.98
  ];
  const { matches } = rankBySimilarity(query, candidates, { topK: 2, similarityThreshold: 0 });
  assert.deepEqual(matches.map((m) => m.chunkId), [2, 4]);
  assert.equal(matches[0].similarity, 1);
});

test('drops candidates below the threshold; the threshold itself is included', () => {
  const query = [1, 0];
  const candidates = [
    { chunkId: 1, vector: [1, 0] }, // 1
    { chunkId: 2, vector: [0, 1] }, // 0
    { chunkId: 3, vector: [-1, 0] }, // -1
  ];
  assert.deepEqual(rankBySimilarity(query, candidates, { topK: 5, similarityThreshold: 0.5 }).matches.map((m) => m.chunkId), [1]);
  assert.deepEqual(rankBySimilarity(query, candidates, { topK: 5, similarityThreshold: 0 }).matches.map((m) => m.chunkId), [1, 2]);
});

test('equal similarities are ordered by chunk id, so results are deterministic', () => {
  const candidates = [5, 2, 9, 1].map((chunkId) => ({ chunkId, vector: [2, 0] }));
  const { matches } = rankBySimilarity([1, 0], candidates, { topK: 3, similarityThreshold: 0 });
  assert.deepEqual(matches.map((m) => m.chunkId), [1, 2, 5]);
});

test('skips vectors with other dimensions instead of failing', () => {
  const candidates = [
    { chunkId: 1, vector: [1, 0, 0] },
    { chunkId: 2, vector: [1, 0] },
  ];
  const result = rankBySimilarity([1, 0], candidates, { topK: 5, similarityThreshold: 0 });
  assert.deepEqual(result.matches.map((m) => m.chunkId), [2]);
  assert.equal(result.skipped, 1);
});

test('no candidates gives no matches', () => {
  assert.deepEqual(rankBySimilarity([1, 0], [], { topK: 5, similarityThreshold: 0 }), { matches: [], skipped: 0 });
});

// --- Retrieval service over a real (in-memory) database --------------------------

let db;
let aiClient;
let ingestionService;
let embeddingRepository;
let chunkRepository;

function retrievalService(retrievalConfig = { topK: 5, similarityThreshold: 0 }) {
  return createRetrievalService({
    embeddingService: createEmbeddingService({ aiClient }),
    embeddingRepository,
    chunkRepository,
    retrievalConfig,
    logger: silentLogger,
  });
}

const note = (title, content) => ingestionService.ingest({ sourceType: 'note', title, content });

beforeEach(() => {
  db = openDatabase(':memory:');
  aiClient = createFakeAiClient();
  embeddingRepository = createEmbeddingRepository(db);
  chunkRepository = createChunkRepository(db);
  ingestionService = createIngestionService({
    db,
    itemRepository: createItemRepository(db),
    chunkRepository,
    embeddingRepository,
    embeddingService: createEmbeddingService({ aiClient }),
    urlFetcher: null,
    logger: silentLogger,
  });
});
afterEach(() => db.close());

test('with nothing saved, returns no matches and makes no AI call', async () => {
  const result = await retrievalService().retrieve('What is RAG?');
  assert.deepEqual(result, { model: FAKE_EMBEDDING_MODEL, candidateCount: 0, matches: [] });
  assert.equal(aiClient.calls.length, 0);
});

test('finds the most relevant chunk first and attaches its item', async () => {
  const rag = await note('Learning RAG', 'Retrieval augmented generation combines retrieval with generation by a language model.');
  await note('Gardening', 'Tomatoes need sunlight, water and well drained soil.');
  await note('Cooking', 'Boil pasta in salted water for ten minutes.');

  const question = 'What is retrieval augmented generation?';
  const result = await retrievalService().retrieve(question);

  assert.equal(result.candidateCount, 3);
  const [best] = result.matches;
  const [ragChunk] = chunkRepository.findByItemId(rag.id);
  assert.deepEqual(best, {
    chunkId: ragChunk.id,
    itemId: rag.id,
    chunkIndex: 0,
    content: ragChunk.content,
    title: 'Learning RAG',
    sourceType: 'note',
    sourceUrl: null,
    similarity: cosineSimilarity(fakeEmbedding(question), fakeEmbedding(ragChunk.content)),
  });
  assert.deepEqual(aiClient.calls.at(-1), { operation: 'embed', texts: [question] }, 'the question is embedded once');
});

test('results are sorted by similarity, limited to top K and filtered by threshold', async () => {
  for (let i = 0; i < 8; i += 1) await note(`Note ${i}`, `Shared words alpha beta gamma, plus unique word${i} and filler${i}.`);
  const all = await retrievalService({ topK: 20, similarityThreshold: -1 }).retrieve('alpha beta gamma');
  assert.equal(all.matches.length, 8);
  const similarities = all.matches.map((m) => m.similarity);
  assert.deepEqual(similarities, [...similarities].sort((a, b) => b - a));

  const top3 = await retrievalService({ topK: 3, similarityThreshold: -1 }).retrieve('alpha beta gamma');
  assert.deepEqual(top3.matches, all.matches.slice(0, 3));

  const threshold = similarities[4];
  const filtered = await retrievalService({ topK: 20, similarityThreshold: threshold }).retrieve('alpha beta gamma');
  assert.ok(filtered.matches.every((m) => m.similarity >= threshold));
  assert.ok(filtered.matches.length >= 5);
});

test('a high threshold can leave no relevant chunks even when content exists', async () => {
  await note('Gardening', 'Tomatoes need sunlight, water and well drained soil.');
  const result = await retrievalService({ topK: 5, similarityThreshold: 0.99 }).retrieve('quantum chromodynamics');
  assert.equal(result.candidateCount, 1);
  assert.deepEqual(result.matches, []);
});

test('only vectors of the configured model are searched', async () => {
  const item = await note('Note', 'Alpha beta gamma.');
  const [chunk] = chunkRepository.findByItemId(item.id);
  embeddingRepository.insertMany([{ chunkId: chunk.id, vector: [1, 0, 0], model: 'other-model' }]);

  const result = await retrievalService().retrieve('alpha beta gamma');
  assert.equal(result.candidateCount, 1);
  assert.deepEqual(result.matches.map((m) => m.chunkId), [chunk.id]);
});

test('each match maps to a real chunk and its own item, across multi-chunk items', async () => {
  const paragraphs = Array.from({ length: 12 }, (_, i) => `Paragraph ${i} about topic${i}. ${'Some longer filler sentence here. '.repeat(12)}`);
  const long = await note('Long', paragraphs.join('\n\n'));
  const short = await note('Short', 'A short note about topic3.');
  assert.ok(long.chunkCount > 1);

  const result = await retrievalService({ topK: 20, similarityThreshold: -1 }).retrieve('topic3');
  assert.equal(result.matches.length, long.chunkCount + short.chunkCount);
  for (const match of result.matches) {
    const owner = match.itemId === long.id ? long : short;
    assert.equal(match.title, owner.title);
    const stored = chunkRepository.findByItemId(owner.id).find((c) => c.id === match.chunkId);
    assert.ok(stored, 'chunk belongs to the cited item');
    assert.equal(match.content, stored.content);
    assert.equal(match.chunkIndex, stored.chunkIndex);
  }
});

test('findSourcesByIds returns nothing for an empty or unknown id list', () => {
  assert.deepEqual(chunkRepository.findSourcesByIds([]), []);
  assert.deepEqual(chunkRepository.findSourcesByIds([999]), []);
});

test('an AI failure while embedding the question is passed on', async () => {
  await note('Note', 'Alpha.');
  aiClient.embed = async () => {
    const err = new Error('rate limited');
    err.status = 429;
    throw err;
  };
  await assert.rejects(retrievalService().retrieve('alpha'), /rate limited/);
});

test('embedQuestion rejects a response with the wrong number of vectors', async () => {
  const service = createEmbeddingService({ aiClient: { embeddingModel: 'm', embed: async () => [] } });
  await assert.rejects(service.embedQuestion('q'), { code: 'AI_INVALID_RESPONSE', status: 502 });
});
