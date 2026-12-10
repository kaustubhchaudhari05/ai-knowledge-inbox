import { cosineSimilarity } from '../utils/cosineSimilarity.js';

/**
 * Scores candidates against the query vector and returns the best ones.
 * Pure and deterministic: similarity descending, ties broken by lower chunk id.
 * Candidates whose dimensions differ from the query are skipped (counted, not thrown):
 * one bad row must not break every question.
 *
 * @param {number[]} queryVector
 * @param {{ chunkId: number, vector: number[] }[]} candidates
 * @param {{ topK: number, similarityThreshold: number }} options
 * @returns {{ matches: { chunkId: number, similarity: number }[], skipped: number }}
 */
export function rankBySimilarity(queryVector, candidates, { topK, similarityThreshold }) {
  let skipped = 0;
  const scored = [];
  for (const { chunkId, vector } of candidates) {
    if (vector.length !== queryVector.length) {
      skipped += 1;
      continue;
    }
    const similarity = cosineSimilarity(queryVector, vector);
    if (similarity >= similarityThreshold) scored.push({ chunkId, similarity });
  }
  scored.sort((a, b) => b.similarity - a.similarity || a.chunkId - b.chunkId);
  return { matches: scored.slice(0, topK), skipped };
}

/**
 * Semantic search over saved chunks: embed the question with the configured
 * model, compare it with every stored vector of that model (in memory; see
 * README tradeoffs) and return the top K chunks with their source items.
 */
export function createRetrievalService({ embeddingService, embeddingRepository, chunkRepository, retrievalConfig, logger }) {
  const { topK, similarityThreshold } = retrievalConfig;

  return {
    /**
     * @returns {{
     *   model: string,
     *   candidateCount: number,   // stored vectors of this model (0 = nothing saved yet)
     *   matches: { chunkId, itemId, chunkIndex, content, title, sourceType, sourceUrl, similarity }[]
     * }}
     */
    async retrieve(question, { requestId } = {}) {
      const startedAt = Date.now();
      const model = embeddingService.model;
      const candidates = embeddingRepository.findAllByModel(model);

      // Nothing to search: skip the AI call entirely.
      if (candidates.length === 0) {
        logger.info('retrieval completed', { requestId, model, candidateCount: 0, matchCount: 0, durationMs: Date.now() - startedAt });
        return { model, candidateCount: 0, matches: [] };
      }

      const { vector } = await embeddingService.embedQuestion(question, { requestId });
      const { matches: ranked, skipped } = rankBySimilarity(vector, candidates, { topK, similarityThreshold });

      const sourcesById = new Map(chunkRepository.findSourcesByIds(ranked.map((m) => m.chunkId)).map((s) => [s.chunkId, s]));
      const matches = ranked
        .filter((m) => sourcesById.has(m.chunkId)) // deleted between the two reads
        .map((m) => ({ ...sourcesById.get(m.chunkId), similarity: m.similarity }));

      logger[skipped > 0 ? 'warn' : 'info']('retrieval completed', {
        requestId,
        model,
        candidateCount: candidates.length,
        skippedDimensionMismatch: skipped,
        matchCount: matches.length,
        topSimilarity: matches[0]?.similarity ?? null,
        durationMs: Date.now() - startedAt,
      });
      return { model, candidateCount: candidates.length, matches };
    },
  };
}
