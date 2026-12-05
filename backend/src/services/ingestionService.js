import { AppError } from '../utils/errors.js';

/**
 * Ingestion workflow. Currently: save notes.
 * Later steps add URL extraction, chunking and embeddings here.
 */
export function createIngestionService({ itemRepository, logger }) {
  function ingestNote({ title, content }) {
    return itemRepository.insert({ title, content, sourceType: 'note' });
  }

  return {
    /**
     * @param request normalised request from validateIngestRequest
     * @param context { requestId } for logging
     */
    async ingest(request, { requestId } = {}) {
      const startedAt = Date.now();

      if (request.sourceType !== 'note') {
        throw new AppError(501, 'NOT_IMPLEMENTED', 'URL ingestion is not available yet');
      }

      const item = ingestNote(request);

      logger.info('ingestion completed', {
        requestId,
        itemId: item.id,
        sourceType: item.sourceType,
        contentLength: item.content.length,
        durationMs: Date.now() - startedAt,
      });
      return item;
    },
  };
}
