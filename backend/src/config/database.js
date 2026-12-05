import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_VERSION, SCHEMA_V1 } from './schema.js';

const IN_MEMORY = ':memory:';

// Ordered migrations: index 0 brings version 0 to 1, and so on.
const MIGRATIONS = [SCHEMA_V1];

/**
 * Opens (and creates if needed) the SQLite database, enables foreign keys
 * and applies pending schema migrations. Pass ':memory:' for tests.
 */
export function openDatabase(databasePath) {
  if (databasePath !== IN_MEMORY) {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  }

  const db = new DatabaseSync(databasePath);
  try {
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec('PRAGMA busy_timeout = 5000;');
    if (databasePath !== IN_MEMORY) db.exec('PRAGMA journal_mode = WAL;');
    migrate(db);
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}

function migrate(db) {
  const { user_version: current } = db.prepare('PRAGMA user_version').get();
  if (current > SCHEMA_VERSION) {
    throw new Error(`Database schema version ${current} is newer than this application supports (${SCHEMA_VERSION})`);
  }
  for (let version = current; version < SCHEMA_VERSION; version += 1) {
    withTransaction(db, () => {
      db.exec(MIGRATIONS[version]);
      db.exec(`PRAGMA user_version = ${version + 1};`);
    });
  }
}

/**
 * Runs `work` inside a transaction: commits if it returns, rolls back if it
 * throws. `work` must be synchronous (node:sqlite is synchronous); do slow
 * async work such as API calls before opening the transaction.
 */
export function withTransaction(db, work) {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = work();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    if (db.isTransaction) db.exec('ROLLBACK;');
    throw err;
  }
}

/** True if the database answers a trivial query. */
export function isDatabaseHealthy(db) {
  try {
    return db.isOpen && db.prepare('SELECT 1 AS ok').get().ok === 1;
  } catch {
    return false;
  }
}
