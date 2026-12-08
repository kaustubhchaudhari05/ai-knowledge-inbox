import { buildRagMessages } from './promptBuilder.js';

export const NO_CONTENT_TEXT = 'You have not saved any content yet. Add a note or URL first.';
export const NO_RELEVANT_CONTENT_TEXT = 'None of your saved content seems relevant to this question.';

/**
 * RAG workflow: retrieve the most relevant chunks, build a grounded prompt and
 * ask the chat model. The LLM is not called when there is nothing to ground the
 * answer on; a fixed message is returned instead.
 */
export function createQueryService({ retrievalService, aiClient, logger }) {
  return {
    /**
     * @returns {{
     *   answer: string,
     *   outcome: 'answered' | 'no_content' | 'no_relevant_chunks',
     *   matches: object[]   // retrieved chunks in rank order; matches[i] is source S{i+1}
     * }}
     */
    async answer(question, { requestId } = {}) {
      const startedAt = Date.now();
      let outcome = 'failed';
      let matchCount = 0;
      let llmDurationMs;
      try {
        const { candidateCount, matches } = await retrievalService.retrieve(question, { requestId });
        matchCount = matches.length;

        if (candidateCount === 0) {
          outcome = 'no_content';
          return { answer: NO_CONTENT_TEXT, outcome, matches: [] };
        }
        if (matches.length === 0) {
          outcome = 'no_relevant_chunks';
          return { answer: NO_RELEVANT_CONTENT_TEXT, outcome, matches: [] };
        }

        const llmStartedAt = Date.now();
        const { text } = await aiClient.chat(buildRagMessages(question, matches));
        llmDurationMs = Date.now() - llmStartedAt;
        outcome = 'answered';
        return { answer: text, outcome, matches };
      } catch (err) {
        logger.warn('query failed', { requestId, errorCode: err.code, durationMs: Date.now() - startedAt });
        throw err;
      } finally {
        if (outcome !== 'failed') {
          logger.info('query completed', {
            requestId,
            outcome,
            matchCount,
            chatModel: aiClient.chatModel,
            llmDurationMs,
            durationMs: Date.now() - startedAt,
          });
        }
      }
    },
  };
}
