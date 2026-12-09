import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SavedItemsList from './SavedItemsList.jsx';
import { ApiError } from '../services/apiClient.js';

const ITEMS = [
  { id: 2, title: 'Example Domain', sourceType: 'url', sourceUrl: 'https://example.com/page', createdAt: '2026-12-09T10:15:00.000Z' },
  { id: 1, title: 'Learning RAG', sourceType: 'note', sourceUrl: null, createdAt: '2026-12-08T09:00:00.000Z' },
];

function renderList(props = {}) {
  const handlers = { onRetry: vi.fn(), onDelete: vi.fn() };
  render(
    <SavedItemsList items={ITEMS} status="ready" error={null} deletingIds={new Set()} deleteError={null} {...handlers} {...props} />,
  );
  return handlers;
}

beforeEach(() => {
  vi.spyOn(window, 'confirm');
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('SavedItemsList', () => {
  it('shows each item with title, type, date and a link for URLs', () => {
    renderList();
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);

    const urlRow = within(rows[0]);
    expect(urlRow.getByText('Example Domain')).toBeInTheDocument();
    expect(urlRow.getByText('URL')).toBeInTheDocument();
    expect(urlRow.getByRole('link', { name: 'example.com' })).toHaveAttribute('href', 'https://example.com/page');
    expect(urlRow.getByRole('link')).toHaveAttribute('rel', 'noopener noreferrer');
    expect(rows[0].querySelector('time')).toHaveAttribute('dateTime', '2026-12-09T10:15:00.000Z');
    expect(rows[0].querySelector('time').textContent).toMatch(/2026/);

    const noteRow = within(rows[1]);
    expect(noteRow.getByText('Note')).toBeInTheDocument();
    expect(noteRow.queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows an empty state', () => {
    renderList({ items: [] });
    expect(screen.getByText(/Nothing saved yet/)).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('shows a loading state before the first load', () => {
    renderList({ items: null, status: 'loading' });
    expect(screen.getByRole('status')).toHaveTextContent('Loading saved items…');
  });

  it('shows a load error with a retry button', async () => {
    const user = userEvent.setup();
    const { onRetry } = renderList({ items: null, status: 'error', error: new ApiError('Cannot reach the server.') });
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load saved items: Cannot reach the server.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('keeps showing items when a refresh fails', () => {
    renderList({ status: 'error', error: new ApiError('Timed out.') });
    expect(screen.getByRole('alert')).toHaveTextContent('Could not refresh the list: Timed out.');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('deletes only after confirmation', async () => {
    const user = userEvent.setup();
    const { onDelete } = renderList();

    window.confirm.mockReturnValueOnce(false);
    await user.click(screen.getByRole('button', { name: 'Delete Learning RAG' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Delete “Learning RAG”?'));
    expect(onDelete).not.toHaveBeenCalled();

    window.confirm.mockReturnValueOnce(true);
    await user.click(screen.getByRole('button', { name: 'Delete Learning RAG' }));
    expect(onDelete).toHaveBeenCalledWith(1);
  });

  it('disables the delete button of an item being deleted', () => {
    renderList({ deletingIds: new Set([1]) });
    expect(screen.getByRole('button', { name: 'Delete Learning RAG' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete Learning RAG' })).toHaveTextContent('Deleting…');
    expect(screen.getByRole('button', { name: 'Delete Example Domain' })).toBeEnabled();
  });

  it('shows a delete error', () => {
    renderList({ deleteError: { id: 1, message: 'Server error.' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Could not delete the item: Server error.');
  });
});
