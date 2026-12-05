import { Router } from 'express';
import { createHealthController } from '../controllers/healthController.js';

/** All routes under the /api prefix. `deps` holds shared resources (db, config, logger). */
export function createApiRouter(deps) {
  const router = Router();
  const health = createHealthController(deps);

  router.get('/health', health.getHealth);
  return router;
}
