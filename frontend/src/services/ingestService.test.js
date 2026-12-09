import { describe, it, expect, vi, beforeEach } from 'vitest';
import { apiClient } from './apiClient.js';
import { saveNote, saveUrl } from './ingestService.js';

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('ingestService', () => {
  it('posts a note to /ingest and returns the created item', async () => {
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { id: 1 } });
    await expect(saveNote({ title: 'T', content: 'C' })).resolves.toEqual({ id: 1 });
    expect(post).toHaveBeenCalledWith('/ingest', { sourceType: 'note', title: 'T', content: 'C' });
  });

  it('posts a URL to /ingest', async () => {
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { id: 2 } });
    await expect(saveUrl('https://example.com/')).resolves.toEqual({ id: 2 });
    expect(post).toHaveBeenCalledWith('/ingest', { sourceType: 'url', url: 'https://example.com/' });
  });
});
