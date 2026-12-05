/**
 * Database schema. Bump SCHEMA_VERSION and add a migration step in
 * database.js when the schema changes; never edit an applied version.
 *
 * Timestamps are ISO-8601 UTC strings (e.g. 2026-12-05T07:27:27.609Z).
 */
export const SCHEMA_VERSION = 1;

export const SCHEMA_V1 = `
CREATE TABLE items (
  id          INTEGER PRIMARY KEY,
  title       TEXT NOT NULL CHECK (length(trim(title)) > 0),
  content     TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('note', 'url')),
  source_url  TEXT,
  created_at  DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (source_type <> 'url' OR source_url IS NOT NULL)
);

CREATE INDEX idx_items_created_at ON items (created_at);

CREATE TABLE chunks (
  id          INTEGER PRIMARY KEY,
  item_id     INTEGER NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
  content     TEXT NOT NULL CHECK (length(trim(content)) > 0),
  created_at  DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (item_id, chunk_index)
);

CREATE TABLE embeddings (
  id       INTEGER PRIMARY KEY,
  chunk_id INTEGER NOT NULL REFERENCES chunks (id) ON DELETE CASCADE,
  vector   TEXT NOT NULL,
  model    TEXT NOT NULL,
  UNIQUE (chunk_id, model)
);

CREATE INDEX idx_embeddings_model ON embeddings (model);
`;
