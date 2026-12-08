import { Router } from 'express';
import { createHealthController } from '../controllers/healthController.js';
import { createIngestController } from '../controllers/ingestController.js';
import { createItemRepository } from '../repositories/itemRepository.js';
import { createChunkRepository } from '../repositories/chunkRepository.js';
import { createEmbeddingRepository } from '../repositories/embeddingRepository.js';
import { createIngestionService } from '../services/ingestionService.js';
import { createEmbeddingService } from '../services/embeddingService.js';
import { validateBody } from '../middleware/validateBody.js';
import { validateIngestRequest } from '../validators/ingestValidator.js';

/** All routes under the /api prefix. `deps` holds shared resources (db, logger, urlFetcher, aiClient). */
export function createApiRouter({ db, logger, urlFetcher, aiClient }) {
  const itemRepository = createItemRepository(db);
  const chunkRepository = createChunkRepository(db);
  const embeddingRepository = createEmbeddingRepository(db);
  const embeddingService = createEmbeddingService({ aiClient });
  const ingestionService = createIngestionService({
    db,
    itemRepository,
    chunkRepository,
    embeddingRepository,
    embeddingService,
    urlFetcher,
    logger,
  });

  const health = createHealthController({ db });
  const ingest = createIngestController({ ingestionService });

  const router = Router();
  router.get('/health', health.getHealth);
  router.post('/ingest', validateBody(validateIngestRequest), ingest.ingest);
  return router;
}
