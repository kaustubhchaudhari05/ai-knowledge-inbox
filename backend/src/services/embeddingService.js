import { AppError } from '../utils/errors.js';

/**
 * Turns text into vectors with the configured AI client. Chunks and questions
 * go through the same service so they always use the same model.
 */
export function createEmbeddingService({ aiClient }) {
  return {
    /** The model whose vectors this service produces (stored with each vector). */
    get model() {
      return aiClient.embeddingModel;
    },

    /**
     * Embeds chunks in order.
     * @param chunks [{ chunkIndex, content }]
     * @param context { requestId } passed to the AI client for logging
     * @returns {{ model: string, vectors: number[][] }} vectors[i] belongs to chunks[i]
     */
    async embedChunks(chunks, { requestId } = {}) {
      if (chunks.length === 0) return { model: aiClient.embeddingModel, vectors: [] };
      const vectors = await aiClient.embed(chunks.map((chunk) => chunk.content), { requestId });
      if (vectors.length !== chunks.length) {
        throw new AppError(502, 'AI_INVALID_RESPONSE', 'The AI provider returned the wrong number of embeddings');
      }
      return { model: aiClient.embeddingModel, vectors };
    },

    /**
     * Embeds a question with the same model as the chunks.
     * @returns {{ model: string, vector: number[] }}
     */
    async embedQuestion(question, { requestId } = {}) {
      const vectors = await aiClient.embed([question], { requestId });
      if (vectors.length !== 1) {
        throw new AppError(502, 'AI_INVALID_RESPONSE', 'The AI provider returned the wrong number of embeddings');
      }
      return { model: aiClient.embeddingModel, vector: vectors[0] };
    },
  };
}
