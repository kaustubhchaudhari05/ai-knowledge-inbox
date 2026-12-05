import { describe, it, expect } from 'vitest';
import { toApiError, ApiError } from './apiClient.js';

describe('toApiError', () => {
  it('uses the backend error message and code', () => {
    const err = toApiError({
      response: { status: 404, data: { error: { code: 'NOT_FOUND', message: 'Item not found' } } },
    });
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).toBe('Item not found');
    expect(err.status).toBe(404);
    expect(err.code).toBe('NOT_FOUND');
  });

  it('explains proxy errors without a JSON body', () => {
    const err = toApiError({ response: { status: 502, data: '<html>Bad Gateway</html>' } });
    expect(err.message).toMatch(/backend is running/);
  });

  it('falls back to the HTTP status', () => {
    expect(toApiError({ response: { status: 418, data: {} } }).message).toBe('Request failed (HTTP 418).');
  });

  it('handles timeouts and network failures', () => {
    expect(toApiError({ code: 'ECONNABORTED' }).code).toBe('TIMEOUT');
    expect(toApiError({ code: 'ERR_NETWORK' }).code).toBe('NETWORK_ERROR');
  });
});
