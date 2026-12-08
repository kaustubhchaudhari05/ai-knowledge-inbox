import express from 'express';
import cors from 'cors';
import { requestLogger } from './middleware/requestLogger.js';
import { notFoundHandler, createErrorHandler } from './middleware/errorHandler.js';
import { createApiRouter } from './routes/index.js';
import { createUrlFetcher } from './services/urlFetcher.js';
import { createAiClient } from './services/ai/aiClient.js';

// Upper bound for any JSON body; per-field limits are enforced by validators.
const MAX_JSON_BODY = '1mb';

/**
 * Builds the Express application without starting a server,
 * so tests can run it on a random port with their own config.
 */
export function createApp({
  config,
  logger,
  db,
  urlFetcher = createUrlFetcher(),
  aiClient = createAiClient(config, logger),
}) {
  const app = express();
  app.disable('x-powered-by');

  app.use(requestLogger(logger));
  app.use(cors({ origin: config.corsOrigins }));
  app.use(express.json({ limit: MAX_JSON_BODY }));

  app.use('/api', createApiRouter({ config, logger, db, urlFetcher, aiClient, retrievalConfig: config.retrieval }));

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
