import { describe, it, expect, vi, beforeEach } from 'vitest';
import { apiClient } from './apiClient.js';
import { listItems, deleteItem } from './itemService.js';

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('itemService', () => {
  it('lists items from /items', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [{ id: 1 }] });
    await expect(listItems()).resolves.toEqual([{ id: 1 }]);
    expect(get).toHaveBeenCalledWith('/items');
  });

  it('deletes /items/:id', async () => {
    const del = vi.spyOn(apiClient, 'delete').mockResolvedValue({ status: 204, data: '' });
    await expect(deleteItem(7)).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledWith('/items/7');
  });
});
