import { describe, it, expect, vi, beforeEach } from 'vitest';
import { apiClient } from './apiClient.js';
import { askQuestion } from './queryService.js';

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('queryService', () => {
  it('posts the question to /query and returns the answer with sources', async () => {
    const result = { answer: 'RAG is… [1]', sources: [{ itemId: 1, chunkId: 2 }] };
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: result });

    await expect(askQuestion('What is RAG?')).resolves.toEqual(result);
    expect(post).toHaveBeenCalledWith('/query', { question: 'What is RAG?' });
  });
});
