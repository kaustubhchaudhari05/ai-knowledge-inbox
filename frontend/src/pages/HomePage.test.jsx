import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import HomePage from './HomePage.jsx';
import { listItems, deleteItem } from '../services/itemService.js';
import { saveNote } from '../services/ingestService.js';
import { askQuestion } from '../services/queryService.js';
import { ApiError } from '../services/apiClient.js';

vi.mock('../services/itemService.js', () => ({ listItems: vi.fn(), deleteItem: vi.fn() }));
vi.mock('../services/ingestService.js', () => ({ saveNote: vi.fn(), saveUrl: vi.fn() }));
vi.mock('../services/queryService.js', () => ({ askQuestion: vi.fn() }));

const RAG = { id: 1, title: 'Learning RAG', sourceType: 'note', sourceUrl: null, createdAt: '2026-12-08T09:00:00.000Z' };
const GARDEN = { id: 2, title: 'Gardening', sourceType: 'note', sourceUrl: null, createdAt: '2026-12-09T09:00:00.000Z' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('HomePage — saved knowledge', () => {
  it('loads and shows the saved items with a count', async () => {
    listItems.mockResolvedValue([GARDEN, RAG]);
    render(<HomePage />);

    expect(screen.getByText('Loading saved items…')).toBeInTheDocument();
    expect(await screen.findByText('Gardening')).toBeInTheDocument();
    expect(screen.getByText('Learning RAG')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Saved knowledge (2)' })).toBeInTheDocument();
  });

  it('refreshes the list after a note is saved', async () => {
    const user = userEvent.setup();
    listItems.mockResolvedValueOnce([]).mockResolvedValueOnce([RAG]);
    saveNote.mockResolvedValue({ ...RAG, chunkCount: 1 });
    render(<HomePage />);
    expect(await screen.findByText(/Nothing saved yet/)).toBeInTheDocument();

    await user.type(screen.getByLabelText('Title'), 'Learning RAG');
    await user.type(screen.getByLabelText('Content'), 'RAG text');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('heading', { name: 'Saved knowledge (1)' })).toBeInTheDocument();
    expect(listItems).toHaveBeenCalledTimes(2);
  });

  it('removes a deleted item from the list', async () => {
    const user = userEvent.setup();
    listItems.mockResolvedValue([GARDEN, RAG]);
    deleteItem.mockResolvedValue();
    render(<HomePage />);

    await user.click(await screen.findByRole('button', { name: 'Delete Gardening' }));

    expect(deleteItem).toHaveBeenCalledWith(2);
    await waitFor(() => expect(screen.queryByText('Gardening')).not.toBeInTheDocument());
    expect(screen.getByText('Learning RAG')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Saved knowledge (1)' })).toBeInTheDocument();
  });

  it('treats an item that is already gone (404) as deleted', async () => {
    const user = userEvent.setup();
    listItems.mockResolvedValue([RAG]);
    deleteItem.mockRejectedValue(new ApiError('Item 1 not found', { status: 404 }));
    render(<HomePage />);

    await user.click(await screen.findByRole('button', { name: 'Delete Learning RAG' }));

    expect(await screen.findByText(/Nothing saved yet/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the item and shows an error when deleting fails', async () => {
    const user = userEvent.setup();
    listItems.mockResolvedValue([RAG]);
    deleteItem.mockRejectedValue(new ApiError('The server is not responding.', { status: 503 }));
    render(<HomePage />);

    await user.click(await screen.findByRole('button', { name: 'Delete Learning RAG' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not delete the item: The server is not responding.');
    expect(screen.getByRole('button', { name: 'Delete Learning RAG' })).toBeEnabled();
  });

  it('shows a load error and loads again on retry', async () => {
    const user = userEvent.setup();
    listItems.mockRejectedValueOnce(new ApiError('Cannot reach the server.')).mockResolvedValueOnce([RAG]);
    render(<HomePage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Learning RAG')).toBeInTheDocument();
  });
});

describe('HomePage — ask AI', () => {
  it('answers a question about saved content with its sources', async () => {
    const user = userEvent.setup();
    listItems.mockResolvedValue([RAG]);
    askQuestion.mockResolvedValue({
      answer: 'RAG combines retrieval and generation [1].',
      sources: [{ itemId: 1, title: 'Learning RAG', chunkId: 5, snippet: 'RAG combines…', similarity: 0.91 }],
    });
    render(<HomePage />);
    await screen.findByText('Learning RAG');

    const askSection = screen.getByRole('region', { name: 'Ask AI' });
    await user.type(within(askSection).getByLabelText('Question'), 'What is RAG?');
    await user.click(within(askSection).getByRole('button', { name: 'Ask' }));

    expect(await within(askSection).findByText(/RAG combines retrieval and generation/)).toBeInTheDocument();
    expect(within(askSection).getByRole('link', { name: 'Source 1: Learning RAG' })).toBeInTheDocument();
    expect(within(askSection).getByText('similarity 0.91')).toBeInTheDocument();
  });
});

describe('HomePage — ask AI after a delete', () => {
  it('marks a cited source as deleted when its item is deleted', async () => {
    const user = userEvent.setup();
    listItems.mockResolvedValue([GARDEN, RAG]);
    deleteItem.mockResolvedValue();
    askQuestion.mockResolvedValue({
      answer: 'RAG combines retrieval and generation [1].',
      sources: [{ itemId: 1, title: 'Learning RAG', chunkId: 5, snippet: 'RAG combines…', similarity: 0.91 }],
    });
    render(<HomePage />);
    await screen.findByText('Gardening');

    const askSection = screen.getByRole('region', { name: 'Ask AI' });
    await user.type(within(askSection).getByLabelText('Question'), 'What is RAG?');
    await user.click(within(askSection).getByRole('button', { name: 'Ask' }));
    await within(askSection).findByText(/RAG combines retrieval and generation/);
    expect(within(askSection).queryByText('deleted')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete Gardening' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Delete Gardening' })).not.toBeInTheDocument());
    expect(within(askSection).queryByText('deleted')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete Learning RAG' }));
    expect(await within(askSection).findByText('deleted')).toBeInTheDocument();
    expect(within(askSection).getByRole('listitem')).toHaveClass('source--deleted');
  });
});
