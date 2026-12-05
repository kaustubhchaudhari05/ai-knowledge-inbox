import axios from 'axios';

const REQUEST_TIMEOUT_MS = 60_000; // ingestion and AI answers can take a while

/** Error with a user-readable message; `status` and `code` come from the backend when available. */
export class ApiError extends Error {
  constructor(message, { status = null, code = null, details } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const apiClient = axios.create({
  baseURL: '/api',
  timeout: REQUEST_TIMEOUT_MS,
  headers: { 'Content-Type': 'application/json' },
});

/** Converts any Axios failure into an ApiError with a message suitable for the UI. */
export function toApiError(error) {
  if (error instanceof ApiError) return error;

  if (error.response) {
    const { status, data } = error.response;
    const backendError = data?.error;
    if (backendError?.message) {
      return new ApiError(backendError.message, { status, code: backendError.code, details: backendError.details });
    }
    if (status === 502 || status === 503 || status === 504) {
      return new ApiError('The server is not responding. Check that the backend is running.', { status });
    }
    return new ApiError(`Request failed (HTTP ${status}).`, { status });
  }

  if (error.code === 'ECONNABORTED') {
    return new ApiError('The request timed out. Please try again.', { code: 'TIMEOUT' });
  }
  return new ApiError('Cannot reach the server. Check your connection and that the backend is running.', {
    code: 'NETWORK_ERROR',
  });
}

apiClient.interceptors.response.use(
  (response) => response,
  (error) => Promise.reject(toApiError(error)),
);
