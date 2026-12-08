import { ValidationError } from '../utils/errors.js';

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Trims and normalises Windows line endings. */
export function normaliseText(value) {
  return value.replace(/\r\n?/g, '\n').trim();
}

export function rejectUnknownFields(body, allowed) {
  const unknown = Object.keys(body).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) {
    throw new ValidationError(`Unknown field(s): ${unknown.join(', ')}`, { fields: unknown });
  }
}

export function requireString(body, field) {
  if (body[field] === undefined || body[field] === null) {
    throw new ValidationError(`${field} is required`, { field });
  }
  if (typeof body[field] !== 'string') {
    throw new ValidationError(`${field} must be a string`, { field });
  }
  return body[field];
}
