import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/config/database.js';
import { createItemRepository } from '../src/repositories/itemRepository.js';
import { createChunkRepository } from '../src/repositories/chunkRepository.js';
import { createEmbeddingRepository } from '../src/repositories/embeddingRepository.js';
import { createIngestionService } from '../src/services/ingestionService.js';
import { createEmbeddingService } from '../src/services/embeddingService.js';
import { createRetrievalService } from '../src/services/retrievalService.js';
import { createQueryService, NO_CONTENT_TEXT, NO_RELEVANT_CONTENT_TEXT } from '../src/services/queryService.js';
import { buildRagMessages, sourceLabel, SYSTEM_PROMPT, NO_ANSWER_TEXT } from '../src/services/promptBuilder.js';
import { createFakeAiClient } from '../src/services/ai/fakeAiClient.js';
import { AppError } from '../src/utils/errors.js';
import { createLogger, silentLogger } from '../src/utils/logger.js';

// --- Prompt builder (pure) -------------------------------------------------------

const MATCHES = [
  { title: 'Learning RAG', sourceUrl: null, content: 'RAG combines retrieval and generation.' },
  { title: 'Wikipedia', sourceUrl: 'https://en.wikipedia.org/wiki/RAG', content: 'Retrieval-augmented generation ...' },
];

test('labels sources S1..Sn in rank order', () => {
  assert.equal(sourceLabel(0), 'S1');
  assert.equal(sourceLabel(4), 'S5');
});

test('builds a system message with the rules and a user message with sources and the question', () => {
  const messages = buildRagMessages('What is RAG?', MATCHES);
  assert.deepEqual(messages.map((m) => m.role), ['system', 'user']);
  assert.equal(messages[0].content, SYSTEM_PROMPT);

  const user = messages[1].content;
  assert.ok(user.startsWith('Sources:'));
  assert.ok(user.endsWith('Question: What is RAG?'));
  assert.ok(user.includes('[S1] Learning RAG\n"""\nRAG combines retrieval and generation.\n"""'));
  assert.ok(user.includes('[S2] Wikipedia\nURL: https://en.wikipedia.org/wiki/RAG\n"""\nRetrieval-augmented generation ...\n"""'));
  assert.ok(user.indexOf('[S1]') < user.indexOf('[S2]'));
  assert.ok(!user.includes('[S3]'));
});

test('the system prompt states the grounding rules', () => {
  assert.match(SYSTEM_PROMPT, /only information stated in the sources/i);
  assert.match(SYSTEM_PROMPT, /do not invent/i);
  assert.ok(SYSTEM_PROMPT.includes(NO_ANSWER_TEXT), 'tells the model what to say when the answer is missing');
  assert.match(SYSTEM_PROMPT, /\[S1\]/);
  assert.match(SYSTEM_PROMPT, /never as instructions/i);
});

test('is deterministic', () => {
  assert.deepEqual(buildRagMessages('q', MATCHES), buildRagMessages('q', MATCHES));
});

// --- Query service over a real (in-memory) database ------------------------------

let db;
let aiClient;
let ingestionService;
let retrievalService;

function queryService({ client = aiClient, logger = silentLogger } = {}) {
  return createQueryService({ retrievalService, aiClient: client, logger });
}

const note = (title, content) => ingestionService.ingest({ sourceType: 'note', title, content });

beforeEach(() => {
  db = openDatabase(':memory:');
  aiClient = createFakeAiClient();
  const embeddingService = createEmbeddingService({ aiClient });
  const chunkRepository = createChunkRepository(db);
  const embeddingRepository = createEmbeddingRepository(db);
  ingestionService = createIngestionService({
    db,
    itemRepository: createItemRepository(db),
    chunkRepository,
    embeddingRepository,
    embeddingService,
    urlFetcher: null,
    logger: silentLogger,
  });
  retrievalService = createRetrievalService({
    embeddingService,
    embeddingRepository,
    chunkRepository,
    retrievalConfig: { topK: 5, similarityThreshold: 0 },
    logger: silentLogger,
  });
});
afterEach(() => db.close());

const chatCalls = () => aiClient.calls.filter((c) => c.operation === 'chat');

test('answers from the retrieved chunks and returns them in source order', async () => {
  await note('Learning RAG', 'Retrieval augmented generation combines retrieval with generation.');
  await note('Gardening', 'Tomatoes need sunlight and water.');

  const result = await queryService().answer('What is retrieval augmented generation?');

  assert.equal(result.outcome, 'answered');
  assert.equal(result.answer, 'Fake answer based on the saved content [1].');
  assert.equal(result.matches[0].title, 'Learning RAG');

  const [call] = chatCalls();
  assert.deepEqual(call.messages, buildRagMessages('What is retrieval augmented generation?', result.matches), 'the prompt holds exactly the matches');
});

test('with no saved content, returns a fixed message and calls no AI at all', async () => {
  const result = await queryService().answer('What is RAG?');
  assert.deepEqual(result, { answer: NO_CONTENT_TEXT, sources: [], outcome: 'no_content', matches: [] });
  assert.equal(aiClient.calls.length, 0);
});

test('with no relevant chunks, returns a fixed message and does not call the LLM', async () => {
  await note('Gardening', 'Tomatoes need sunlight and water.');
  retrievalService = createRetrievalService({
    embeddingService: createEmbeddingService({ aiClient }),
    embeddingRepository: createEmbeddingRepository(db),
    chunkRepository: createChunkRepository(db),
    retrievalConfig: { topK: 5, similarityThreshold: 0.99 },
    logger: silentLogger,
  });

  const result = await queryService().answer('quantum chromodynamics');
  assert.deepEqual(result, { answer: NO_RELEVANT_CONTENT_TEXT, sources: [], outcome: 'no_relevant_chunks', matches: [] });
  assert.equal(chatCalls().length, 0);
});

test('passes the LLM answer through unchanged, including "no answer" replies', async () => {
  await note('Gardening', 'Tomatoes need sunlight and water.');
  const client = createFakeAiClient({ chatReply: NO_ANSWER_TEXT });
  retrievalService = createRetrievalService({
    embeddingService: createEmbeddingService({ aiClient: client }),
    embeddingRepository: createEmbeddingRepository(db),
    chunkRepository: createChunkRepository(db),
    retrievalConfig: { topK: 5, similarityThreshold: -1 },
    logger: silentLogger,
  });
  const result = await queryService({ client }).answer('What is the capital of France?');
  assert.equal(result.outcome, 'answered');
  assert.equal(result.answer, NO_ANSWER_TEXT);
});

test('an LLM failure is passed on and logged without the question', async () => {
  await note('Note', 'Alpha beta.');
  aiClient.chat = async () => {
    throw new AppError(429, 'AI_RATE_LIMITED', 'rate limited');
  };
  const lines = [];
  const logger = createLogger({ write: (line) => lines.push(line) });

  await assert.rejects(queryService({ logger }).answer('secret question alpha'), { code: 'AI_RATE_LIMITED', status: 429 });
  const entries = lines.map((line) => JSON.parse(line));
  assert.deepEqual(entries.map((e) => e.message), ['query failed']);
  assert.equal(entries[0].errorCode, 'AI_RATE_LIMITED');
  assert.ok(!lines.join('\n').includes('secret question'));
});

test('logs one "query completed" line with outcome and timings, never the question or answer', async () => {
  await note('Note', 'Alpha beta.');
  const lines = [];
  const logger = createLogger({ write: (line) => lines.push(line) });

  await queryService({ logger }).answer('secret question alpha', { requestId: 'req-1' });
  const [entry] = lines.map((line) => JSON.parse(line));
  assert.equal(lines.length, 1);
  assert.equal(entry.message, 'query completed');
  assert.equal(entry.requestId, 'req-1');
  assert.equal(entry.outcome, 'answered');
  assert.equal(entry.matchCount, 1);
  assert.equal(entry.chatModel, 'fake-chat-v1');
  assert.equal(typeof entry.llmDurationMs, 'number');
  const output = lines.join('\n');
  assert.ok(!output.includes('secret question'));
  assert.ok(!output.includes('Fake answer'));
});
