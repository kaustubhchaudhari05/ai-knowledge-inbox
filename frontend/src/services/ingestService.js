import { apiClient } from './apiClient.js';

/** POST /api/ingest (note) → created item { id, title, sourceType, sourceUrl, content, createdAt, chunkCount } */
export async function saveNote({ title, content }) {
  const { data } = await apiClient.post('/ingest', { sourceType: 'note', title, content });
  return data;
}

/** POST /api/ingest (URL) → created item; the backend fetches and extracts the page. */
export async function saveUrl(url) {
  const { data } = await apiClient.post('/ingest', { sourceType: 'url', url });
  return data;
}
