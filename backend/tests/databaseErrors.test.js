import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isDatabaseUnavailableError } from '../src/utils/databaseErrors.js';

/** Runs `work` and returns the error it throws. */
function errorOf(work) {
  try {
    work();
  } catch (error) {
    return error;
  }
  assert.fail('expected an error');
}

test('a closed database is unavailable, also for statements prepared before closing', () => {
  const db = new DatabaseSync(':memory:');
  const prepared = db.prepare('SELECT 1');
  db.close();
  assert.equal(isDatabaseUnavailableError(errorOf(() => db.prepare('SELECT 1'))), true);
  assert.equal(isDatabaseUnavailableError(errorOf(() => prepared.all())), true);
});

test('a locked database is unavailable', () => {
  const dir = mkdtempSync(join(tmpdir(), 'inbox-db-'));
  const path = join(dir, 'locked.db');
  const holder = new DatabaseSync(path);
  const other = new DatabaseSync(path);
  try {
    holder.exec('CREATE TABLE t (x); BEGIN IMMEDIATE');
    other.exec('PRAGMA busy_timeout = 0');
    const error = errorOf(() => other.exec('BEGIN IMMEDIATE'));
    assert.equal(error.errcode, 5); // SQLITE_BUSY
    assert.equal(isDatabaseUnavailableError(error), true);
  } finally {
    holder.exec('ROLLBACK');
    holder.close();
    other.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('extended result codes are matched by their primary code', () => {
  const sqliteError = (errcode) => Object.assign(new Error('x'), { code: 'ERR_SQLITE_ERROR', errcode });
  assert.equal(isDatabaseUnavailableError(sqliteError(261)), true); // SQLITE_BUSY_RECOVERY
  assert.equal(isDatabaseUnavailableError(sqliteError(14)), true); // SQLITE_CANTOPEN
  assert.equal(isDatabaseUnavailableError(sqliteError(13)), true); // SQLITE_FULL
  assert.equal(isDatabaseUnavailableError(sqliteError(1546)), true); // SQLITE_IOERR_TRUNCATE
});

test('bugs and constraint violations are not "unavailable"', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE t (x TEXT NOT NULL)');
  assert.equal(isDatabaseUnavailableError(errorOf(() => db.exec('INSERT INTO t VALUES (NULL)'))), false); // constraint
  assert.equal(isDatabaseUnavailableError(errorOf(() => db.exec('SELECT * FROM missing'))), false); // SQL error
  db.close();

  assert.equal(isDatabaseUnavailableError(new Error('database is not open')), false); // no node:sqlite code
  assert.equal(isDatabaseUnavailableError(new TypeError('boom')), false);
  assert.equal(isDatabaseUnavailableError(undefined), false);
});
