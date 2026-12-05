import { Router } from 'express';
import { getHealth } from '../controllers/healthController.js';

/** All routes under the /api prefix. */
export function createApiRouter() {
  const router = Router();
  router.get('/health', getHealth);
  return router;
}
