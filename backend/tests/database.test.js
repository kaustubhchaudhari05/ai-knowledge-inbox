import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, withTransaction, isDatabaseHealthy } from '../src/config/database.js';
import { SCHEMA_VERSION } from '../src/config/schema.js';
import { startTestServer } from './helpers/testServer.js';

let db;
beforeEach(() => {
  db = openDatabase(':memory:');
});
afterEach(() => {
  if (db.isOpen) db.close();
});

function insertNote(title = 'Note', content = 'Some content') {
  return Number(
    db.prepare("INSERT INTO items (title, content, source_type) VALUES (?, ?, 'note')").run(title, content).lastInsertRowid,
  );
}

function insertChunk(itemId, index, content = 'chunk text') {
  return Number(
    db.prepare('INSERT INTO chunks (item_id, chunk_index, content) VALUES (?, ?, ?)').run(itemId, index, content).lastInsertRowid,
  );
}

function count(table) {
  return db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
}

test('creates the schema and records its version', () => {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all()
    .map((row) => row.name);
  assert.deepEqual(tables, ['chunks', 'embeddings', 'items']);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, SCHEMA_VERSION);
});

test('enables foreign keys', () => {
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  assert.throws(() => insertChunk(999, 0), /FOREIGN KEY constraint failed/);
});

test('sets created_at as an ISO UTC timestamp', () => {
  const id = insertNote();
  const { created_at: createdAt } = db.prepare('SELECT created_at FROM items WHERE id = ?').get(id);
  assert.match(createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
});

test('deleting an item removes its chunks and embeddings', () => {
  const itemId = insertNote();
  const chunkId = insertChunk(itemId, 0);
  db.prepare("INSERT INTO embeddings (chunk_id, vector, model) VALUES (?, '[0.1,0.2]', 'm')").run(chunkId);
  const otherItem = insertNote('Other');
  insertChunk(otherItem, 0);

  db.prepare('DELETE FROM items WHERE id = ?').run(itemId);

  assert.equal(count('items'), 1);
  assert.equal(count('chunks'), 1);
  assert.equal(count('embeddings'), 0);
});

test('rejects invalid rows', () => {
  assert.throws(() => db.prepare("INSERT INTO items (title, content, source_type) VALUES ('t', 'c', 'pdf')").run(), /CHECK constraint failed/);
  assert.throws(() => db.prepare("INSERT INTO items (title, content, source_type) VALUES ('t', 'c', 'url')").run(), /CHECK constraint failed/);
  assert.throws(() => db.prepare("INSERT INTO items (title, content, source_type) VALUES ('  ', 'c', 'note')").run(), /CHECK constraint failed/);
  const itemId = insertNote();
  assert.throws(() => insertChunk(itemId, 0, '   '), /CHECK constraint failed/);
});

test('prevents duplicate chunk positions and duplicate embeddings', () => {
  const itemId = insertNote();
  const chunkId = insertChunk(itemId, 0);
  assert.throws(() => insertChunk(itemId, 0), /UNIQUE constraint failed/);

  const insertEmbedding = db.prepare("INSERT INTO embeddings (chunk_id, vector, model) VALUES (?, '[1]', ?)");
  insertEmbedding.run(chunkId, 'model-a');
  assert.throws(() => insertEmbedding.run(chunkId, 'model-a'), /UNIQUE constraint failed/);
  insertEmbedding.run(chunkId, 'model-b'); // another model is allowed
});

test('withTransaction commits on success and rolls back on error', () => {
  const result = withTransaction(db, () => {
    insertNote('A');
    return 'done';
  });
  assert.equal(result, 'done');
  assert.equal(count('items'), 1);

  assert.throws(
    () =>
      withTransaction(db, () => {
        const itemId = insertNote('B');
        insertChunk(itemId, 0);
        insertChunk(itemId, 0); // duplicate -> whole transaction rolls back
      }),
    /UNIQUE constraint failed/,
  );
  assert.equal(count('items'), 1);
  assert.equal(count('chunks'), 0);
  assert.equal(db.isTransaction, false);
});

test('reopening a file database keeps data and does not re-run migrations', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-db-'));
  const file = path.join(dir, 'nested', 'test.db');
  try {
    const first = openDatabase(file);
    first.prepare("INSERT INTO items (title, content, source_type) VALUES ('t', 'c', 'note')").run();
    assert.equal(first.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
    first.close();

    const second = openDatabase(file);
    assert.equal(second.prepare('SELECT COUNT(*) AS n FROM items').get().n, 1);
    second.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('refuses a database from a newer schema version', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-db-'));
  const file = path.join(dir, 'test.db');
  try {
    const first = openDatabase(file);
    first.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1};`);
    first.close();
    assert.throws(() => openDatabase(file), /newer than this application supports/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('isDatabaseHealthy reflects the connection state', () => {
  assert.equal(isDatabaseHealthy(db), true);
  db.close();
  assert.equal(isDatabaseHealthy(db), false);
});

test('GET /api/health returns 503 when the database is unreachable', async () => {
  const server = await startTestServer();
  try {
    server.db.close();
    const res = await fetch(`${server.baseUrl}/api/health`);
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { status: 'error', database: 'unreachable' });
  } finally {
    await server.close();
  }
});
