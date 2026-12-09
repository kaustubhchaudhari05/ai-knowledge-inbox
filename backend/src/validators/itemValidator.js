import { ValidationError } from '../utils/errors.js';

/** Validates route params with an `:id` and returns `{ id }` as a number. 400 if not a positive integer. */
export function validateItemIdParams(params) {
  const raw = params.id;
  const id = Number(raw);
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(id)) {
    throw new ValidationError('id must be a positive integer', { field: 'id' });
  }
  return { id };
}
