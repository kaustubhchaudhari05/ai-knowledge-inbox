import { withTransaction } from '../config/database.js';
import { UnprocessableError } from '../utils/errors.js';
import { INGEST_LIMITS } from '../validators/ingestValidator.js';
import { extractPageContent } from './contentExtractor.js';
import { chunkText } from './chunkingService.js';

export const JAVASCRIPT_REQUIRED_MESSAGE =
  'This page builds its content with JavaScript, which the app does not run. ' +
  'Open it in your browser, copy the text you need and save it as a note.';

/** Cuts text to the content limit, preferring to end at a paragraph boundary. */
function truncateContent(text, maxLength) {
  if (text.length <= maxLength) return { content: text, truncated: false };
  const slice = text.slice(0, maxLength);
  const lastBreak = slice.lastIndexOf('\n\n');
  const content = (lastBreak > maxLength * 0.8 ? slice.slice(0, lastBreak) : slice).trimEnd();
  return { content, truncated: true };
}

/**
 * Ingestion workflow:
 *   1. prepare — build the document (fetch + extract for URLs), chunk it and
 *      embed the chunks; all slow or failing work happens here, outside the
 *      database, so a failure (e.g. the AI provider is down) saves nothing;
 *   2. save    — insert the item, its chunks and their vectors in one
 *      transaction, so an item never exists without all of its embeddings.
 */
export function createIngestionService({
  db,
  itemRepository,
  chunkRepository,
  embeddingRepository,
  embeddingService,
  urlFetcher,
  logger,
}) {
  function prepareNote({ title, content }) {
    return { title, content, sourceType: 'note', sourceUrl: null, truncated: false };
  }

  async function prepareUrl({ url }) {
    const page = await urlFetcher.fetchPage(url);
    const { title, text, requiresJavaScript } = extractPageContent(page);
    if (requiresJavaScript) {
      throw new UnprocessableError('EXTRACTION_FAILED', JAVASCRIPT_REQUIRED_MESSAGE, { reason: 'JAVASCRIPT_REQUIRED' });
    }
    if (text === '') {
      throw new UnprocessableError('EXTRACTION_FAILED', 'No readable text could be extracted from this page');
    }
    const { content, truncated } = truncateContent(text, INGEST_LIMITS.contentMaxLength);
    return { title, content, sourceType: 'url', sourceUrl: page.finalUrl, truncated };
  }

  /** `embeddings.vectors[i]` belongs to `chunks[i]`. */
  function save(document, chunks, embeddings) {
    return withTransaction(db, () => {
      const item = itemRepository.insert(document);
      const savedChunks = chunkRepository.insertMany(item.id, chunks);
      embeddingRepository.insertMany(
        savedChunks.map((chunk, i) => ({ chunkId: chunk.id, vector: embeddings.vectors[i], model: embeddings.model })),
      );
      return { ...item, chunkCount: savedChunks.length };
    });
  }

  return {
    /**
     * @param request normalised request from validateIngestRequest
     * @param context { requestId } for logging
     * @returns the created item plus `chunkCount`
     */
    async ingest(request, { requestId } = {}) {
      const startedAt = Date.now();
      try {
        const document = request.sourceType === 'url' ? await prepareUrl(request) : prepareNote(request);
        const chunks = chunkText(document.content);
        if (chunks.length === 0) {
          throw new UnprocessableError('EMPTY_CONTENT', 'The content contains no text to store');
        }

        const embeddingStartedAt = Date.now();
        const embeddings = await embeddingService.embedChunks(chunks, { requestId });
        const embeddingDurationMs = Date.now() - embeddingStartedAt;

        const item = save(document, chunks, embeddings);

        logger.info('ingestion completed', {
          requestId,
          itemId: item.id,
          sourceType: item.sourceType,
          contentLength: item.content.length,
          truncated: document.truncated,
          chunkCount: item.chunkCount,
          embeddingModel: embeddings.model,
          embeddingDurationMs,
          durationMs: Date.now() - startedAt,
        });
        return item;
      } catch (err) {
        logger.warn('ingestion failed', {
          requestId,
          sourceType: request.sourceType,
          errorCode: err.code,
          durationMs: Date.now() - startedAt,
        });
        throw err;
      }
    },
  };
}
