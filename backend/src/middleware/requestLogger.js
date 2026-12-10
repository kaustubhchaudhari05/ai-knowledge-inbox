import { randomUUID } from 'node:crypto';

/**
 * Assigns every request an ID (returned as X-Request-Id) and logs one line per request:
 * - 'request completed': method, path, status, duration, and the error code for errors;
 * - 'request aborted': the client disconnected before the response was sent
 *   (e.g. the tab was closed while a URL was being fetched).
 * Query strings and bodies are not logged.
 */
export function requestLogger(logger) {
  return (req, res, next) => {
    const startedAt = process.hrtime.bigint();
    req.id = randomUUID();
    res.setHeader('X-Request-Id', req.id);

    const baseFields = () => ({
      requestId: req.id,
      method: req.method,
      path: req.originalUrl.split('?')[0],
      durationMs: Math.round(Number(process.hrtime.bigint() - startedAt) / 1e5) / 10,
    });

    res.on('finish', () => {
      const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
      logger[level]('request completed', { ...baseFields(), status: res.statusCode, errorCode: res.locals.errorCode });
    });

    res.on('close', () => {
      if (!res.writableFinished) logger.warn('request aborted', baseFields());
    });

    next();
  };
}
