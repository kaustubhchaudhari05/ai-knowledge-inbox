import { Router } from 'express';
import { createHealthController } from '../controllers/healthController.js';
import { createIngestController } from '../controllers/ingestController.js';
import { createQueryController } from '../controllers/queryController.js';
import { createItemController } from '../controllers/itemController.js';
import { createItemRepository } from '../repositories/itemRepository.js';
import { createChunkRepository } from '../repositories/chunkRepository.js';
import { createEmbeddingRepository } from '../repositories/embeddingRepository.js';
import { createIngestionService } from '../services/ingestionService.js';
import { createEmbeddingService } from '../services/embeddingService.js';
import { createRetrievalService } from '../services/retrievalService.js';
import { createQueryService } from '../services/queryService.js';
import { createItemService } from '../services/itemService.js';
import { validateBody, validateParams } from '../middleware/validateBody.js';
import { validateIngestRequest } from '../validators/ingestValidator.js';
import { validateQueryRequest } from '../validators/queryValidator.js';
import { validateItemIdParams } from '../validators/itemValidator.js';

/** All routes under the /api prefix. `deps` holds shared resources (db, logger, urlFetcher, aiClient, retrievalConfig). */
export function createApiRouter({ db, logger, urlFetcher, aiClient, retrievalConfig }) {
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

  const retrievalService = createRetrievalService({
    embeddingService,
    embeddingRepository,
    chunkRepository,
    retrievalConfig,
    logger,
  });
  const queryService = createQueryService({ retrievalService, aiClient, logger });
  const itemService = createItemService({ itemRepository, logger });

  const health = createHealthController({ db });
  const ingest = createIngestController({ ingestionService });
  const query = createQueryController({ queryService });
  const items = createItemController({ itemService });

  const router = Router();
  router.get('/health', health.getHealth);
  router.post('/ingest', validateBody(validateIngestRequest), ingest.ingest);
  router.post('/query', validateBody(validateQueryRequest), query.query);
  router.get('/items', items.listItems);
  router.get('/items/:id', validateParams(validateItemIdParams), items.getItem);
  router.delete('/items/:id', validateParams(validateItemIdParams), items.deleteItem);
  return router;
}
