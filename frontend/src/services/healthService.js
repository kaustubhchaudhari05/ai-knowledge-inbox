import { apiClient } from './apiClient.js';

/** GET /api/health → { status, database } */
export async function getHealth() {
  const { data } = await apiClient.get('/health');
  return data;
}
