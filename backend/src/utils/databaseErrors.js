// SQLite primary result codes that mean "temporarily unavailable" rather than a bug.
// node:sqlite may report extended codes (e.g. 261 = SQLITE_BUSY_RECOVERY); the low byte is the primary code.
const UNAVAILABLE_SQLITE_CODES = new Set([
  5, // SQLITE_BUSY: locked by another connection (after busy_timeout)
  6, // SQLITE_LOCKED
  10, // SQLITE_IOERR: disk I/O error
  13, // SQLITE_FULL: disk full
  14, // SQLITE_CANTOPEN: file cannot be opened
]);

/** True for errors meaning the database cannot be used right now (closed, locked, disk problems). */
export function isDatabaseUnavailableError(error) {
  // Closed database: new statements fail with 'database is not open'; statements prepared
  // earlier (the repositories prepare theirs once) fail with 'statement has been finalized'.
  if (error?.code === 'ERR_INVALID_STATE' && /database is not open|statement has been finalized/i.test(error.message)) return true;
  return error?.code === 'ERR_SQLITE_ERROR' && UNAVAILABLE_SQLITE_CODES.has(Number(error.errcode) & 0xff);
}
