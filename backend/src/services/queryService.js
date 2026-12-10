import { buildRagMessages } from './promptBuilder.js';
import { buildCitedAnswer } from './citationService.js';

export const NO_CONTENT_TEXT = 'You have not saved any content yet. Add a note or URL first.';
export const NO_RELEVANT_CONTENT_TEXT = 'None of your saved content seems relevant to this question.';

/**
 * RAG workflow: retrieve the most relevant chunks, build a grounded prompt and
 * ask the chat model. The LLM is not called when there is nothing to ground the
 * answer on; a fixed message is returned instead. Citations are mapped by
 * citationService (deterministic), never by the LLM.
 */
export function createQueryService({ retrievalService, aiClient, logger }) {
  return {
    /**
     * @returns {{
     *   answer: string,      // [n] refers to sources[n - 1]
     *   sources: { itemId, title, chunkId, snippet, similarity }[],
     *   outcome: 'answered' | 'no_content' | 'no_relevant_chunks',
     *   matches: object[]    // all retrieved chunks in rank order (for logging and tests)
     * }}
     */
    async answer(question, { requestId } = {}) {
      const startedAt = Date.now();
      let outcome = 'failed';
      let matchCount = 0;
      let llmDurationMs;
      let sourceCount = 0;
      try {
        const { candidateCount, matches } = await retrievalService.retrieve(question, { requestId });
        matchCount = matches.length;

        if (candidateCount === 0) {
          outcome = 'no_content';
          return { answer: NO_CONTENT_TEXT, sources: [], outcome, matches: [] };
        }
        if (matches.length === 0) {
          outcome = 'no_relevant_chunks';
          return { answer: NO_RELEVANT_CONTENT_TEXT, sources: [], outcome, matches: [] };
        }

        const llmStartedAt = Date.now();
        const { text } = await aiClient.chat(buildRagMessages(question, matches), { requestId });
        llmDurationMs = Date.now() - llmStartedAt;
        const { answer, sources } = buildCitedAnswer(text, matches);
        sourceCount = sources.length;
        outcome = 'answered';
        return { answer, sources, outcome, matches };
      } catch (err) {
        logger.warn('query failed', { requestId, errorCode: err.code, durationMs: Date.now() - startedAt });
        throw err;
      } finally {
        if (outcome !== 'failed') {
          logger.info('query completed', {
            requestId,
            outcome,
            matchCount,
            sourceCount,
            chatModel: aiClient.chatModel,
            llmDurationMs,
            durationMs: Date.now() - startedAt,
          });
        }
      }
    },
  };
}
