import { AppError } from '../utils/errors.js';
import { isDatabaseUnavailableError } from '../utils/databaseErrors.js';

function sendError(res, req, status, code, message, details) {
  const body = { error: { code, message }, requestId: req.id };
  res.locals.errorCode = code; // added to the 'request completed' log line
  if (details !== undefined) body.error.details = details;
  res.status(status).json(body);
}

/** 404 for any request that no route handled. */
export function notFoundHandler(req, res) {
  sendError(res, req, 404, 'ROUTE_NOT_FOUND', `Route ${req.method} ${req.path} not found`);
}

/**
 * Central error handler. Known errors keep their status and message;
 * an unavailable database (closed, locked, disk problems) becomes 503;
 * anything else becomes a generic 500 so internals are never exposed.
 */
export function createErrorHandler(logger) {
  // Express recognises error handlers by their four parameters.
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    if (err instanceof AppError) {
      return sendError(res, req, err.status, err.code, err.message, err.details);
    }

    // Errors raised by express.json() (body-parser).
    if (err.type === 'entity.parse.failed') {
      return sendError(res, req, 400, 'INVALID_JSON', 'Request body is not valid JSON');
    }
    if (err.type === 'entity.too.large') {
      return sendError(res, req, 413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
    }

    if (isDatabaseUnavailableError(err)) {
      logger.error('database unavailable', {
        requestId: req.id,
        errorCode: err.code,
        sqliteCode: err.errcode,
        errorMessage: err.message,
      });
      return sendError(res, req, 503, 'DATABASE_UNAVAILABLE', 'The database is temporarily unavailable. Please try again.');
    }

    logger.error('unhandled error', {
      requestId: req.id,
      errorName: err.name,
      errorMessage: err.message,
      stack: err.stack,
    });
    return sendError(res, req, 500, 'INTERNAL_ERROR', 'An unexpected error occurred');
  };
}
