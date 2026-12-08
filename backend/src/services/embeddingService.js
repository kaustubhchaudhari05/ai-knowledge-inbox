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
     * @returns {{ model: string, vectors: number[][] }} vectors[i] belongs to chunks[i]
     */
    async embedChunks(chunks) {
      if (chunks.length === 0) return { model: aiClient.embeddingModel, vectors: [] };
      const vectors = await aiClient.embed(chunks.map((chunk) => chunk.content));
      if (vectors.length !== chunks.length) {
        throw new AppError(502, 'AI_INVALID_RESPONSE', 'The AI provider returned the wrong number of embeddings');
      }
      return { model: aiClient.embeddingModel, vectors };
    },

    /**
     * Embeds a question with the same model as the chunks.
     * @returns {{ model: string, vector: number[] }}
     */
    async embedQuestion(question) {
      const vectors = await aiClient.embed([question]);
      if (vectors.length !== 1) {
        throw new AppError(502, 'AI_INVALID_RESPONSE', 'The AI provider returned the wrong number of embeddings');
      }
      return { model: aiClient.embeddingModel, vector: vectors[0] };
    },
  };
}
