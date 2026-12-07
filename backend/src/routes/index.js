import { Router } from 'express';
import { createHealthController } from '../controllers/healthController.js';
import { createIngestController } from '../controllers/ingestController.js';
import { createItemRepository } from '../repositories/itemRepository.js';
import { createChunkRepository } from '../repositories/chunkRepository.js';
import { createIngestionService } from '../services/ingestionService.js';
import { validateBody } from '../middleware/validateBody.js';
import { validateIngestRequest } from '../validators/ingestValidator.js';

/** All routes under the /api prefix. `deps` holds shared resources (db, logger, urlFetcher). */
export function createApiRouter({ db, logger, urlFetcher }) {
  const itemRepository = createItemRepository(db);
  const chunkRepository = createChunkRepository(db);
  const ingestionService = createIngestionService({ db, itemRepository, chunkRepository, urlFetcher, logger });

  const health = createHealthController({ db });
  const ingest = createIngestController({ ingestionService });

  const router = Router();
  router.get('/health', health.getHealth);
  router.post('/ingest', validateBody(validateIngestRequest), ingest.ingest);
  return router;
}
