import { ValidationError, UnprocessableError, PayloadTooLargeError } from '../utils/errors.js';
import { parseHttpUrl } from '../utils/networkSafety.js';
import { isPlainObject, normaliseText, rejectUnknownFields, requireString } from './common.js';

export const INGEST_LIMITS = Object.freeze({
  titleMaxLength: 200,
  contentMaxLength: 100_000,
  urlMaxLength: 2_048,
});

const ALLOWED_FIELDS = {
  note: ['sourceType', 'title', 'content'],
  url: ['sourceType', 'url'],
};

function validateNote(body) {
  rejectUnknownFields(body, ALLOWED_FIELDS.note);

  const title = normaliseText(requireString(body, 'title'));
  const content = normaliseText(requireString(body, 'content'));

  if (title.length > INGEST_LIMITS.titleMaxLength) {
    throw new ValidationError(`title must be at most ${INGEST_LIMITS.titleMaxLength} characters`, { field: 'title' });
  }
  if (title === '') throw new UnprocessableError('EMPTY_CONTENT', 'title must not be empty', { field: 'title' });
  if (content === '') throw new UnprocessableError('EMPTY_CONTENT', 'content must not be empty', { field: 'content' });
  if (content.length > INGEST_LIMITS.contentMaxLength) {
    throw new PayloadTooLargeError(
      'CONTENT_TOO_LARGE',
      `content must be at most ${INGEST_LIMITS.contentMaxLength.toLocaleString('en-US')} characters`,
      { field: 'content' },
    );
  }

  return { sourceType: 'note', title, content };
}

function validateUrlRequest(body) {
  rejectUnknownFields(body, ALLOWED_FIELDS.url);

  const url = requireString(body, 'url').trim();
  if (url === '') throw new UnprocessableError('EMPTY_CONTENT', 'url must not be empty', { field: 'url' });
  if (url.length > INGEST_LIMITS.urlMaxLength) {
    throw new ValidationError(`url must be at most ${INGEST_LIMITS.urlMaxLength} characters`, { field: 'url' });
  }
  // Syntax, protocol and credentials are checked here (400 INVALID_URL);
  // private-address (SSRF) checks happen in the fetcher for every hop.
  return { sourceType: 'url', url: parseHttpUrl(url).toString() };
}

/**
 * Validates a POST /api/ingest body and returns a normalised request:
 *   { sourceType: 'note', title, content } | { sourceType: 'url', url }
 * 400: wrong structure or types; 422: blank values; 413: content too long.
 */
export function validateIngestRequest(body) {
  if (!isPlainObject(body)) {
    throw new ValidationError('Request body must be a JSON object');
  }
  if (body.sourceType === 'note') return validateNote(body);
  if (body.sourceType === 'url') return validateUrlRequest(body);
  throw new ValidationError('sourceType must be "note" or "url"', { field: 'sourceType' });
}
