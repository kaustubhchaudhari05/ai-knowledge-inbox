import { ValidationError, UnprocessableError } from '../utils/errors.js';
import { isPlainObject, normaliseText, rejectUnknownFields, requireString } from './common.js';

export const QUERY_LIMITS = Object.freeze({
  questionMaxLength: 1_000,
});

/**
 * Validates a POST /api/query body and returns `{ question }` (trimmed).
 * 400: wrong structure, type or too long; 422: blank question.
 */
export function validateQueryRequest(body) {
  if (!isPlainObject(body)) {
    throw new ValidationError('Request body must be a JSON object');
  }
  rejectUnknownFields(body, ['question']);

  const question = normaliseText(requireString(body, 'question'));
  if (question === '') {
    throw new UnprocessableError('EMPTY_QUESTION', 'question must not be empty', { field: 'question' });
  }
  if (question.length > QUERY_LIMITS.questionMaxLength) {
    throw new ValidationError(`question must be at most ${QUERY_LIMITS.questionMaxLength.toLocaleString('en-US')} characters`, {
      field: 'question',
    });
  }
  return { question };
}
