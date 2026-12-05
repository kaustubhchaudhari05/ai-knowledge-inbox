/**
 * An error that is safe to show to API clients.
 * `status` is the HTTP status, `code` a stable machine-readable identifier.
 */
export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message, details) {
    super(400, 'VALIDATION_ERROR', message, details);
    this.name = 'ValidationError';
  }
}

/** Structurally valid request whose content cannot be processed (e.g. blank note). */
export class UnprocessableError extends AppError {
  constructor(code, message, details) {
    super(422, code, message, details);
    this.name = 'UnprocessableError';
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(code, message, details) {
    super(413, code, message, details);
    this.name = 'PayloadTooLargeError';
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(404, 'NOT_FOUND', message);
    this.name = 'NotFoundError';
  }
}
