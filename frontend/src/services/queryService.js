import { apiClient } from './apiClient.js';

/**
 * POST /api/query → { answer, sources: [{ itemId, title, chunkId, snippet, similarity }] }
 * `[n]` in the answer refers to sources[n - 1].
 */
export async function askQuestion(question) {
  const { data } = await apiClient.post('/query', { question });
  return data;
}
