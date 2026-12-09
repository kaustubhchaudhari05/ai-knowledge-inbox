import { apiClient } from './apiClient.js';

/** GET /api/items → [{ id, title, sourceType, sourceUrl, createdAt }], newest first */
export async function listItems() {
  const { data } = await apiClient.get('/items');
  return data;
}

/** DELETE /api/items/:id → removes the item, its chunks and embeddings */
export async function deleteItem(id) {
  await apiClient.delete(`/items/${id}`);
}
