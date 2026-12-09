import { useCallback, useEffect, useState } from 'react';
import { listItems, deleteItem as deleteItemRequest } from '../services/itemService.js';

/**
 * Saved items with loading, refresh and delete.
 * - status: 'loading' | 'ready' | 'error' (of the last list request)
 * - refresh() reloads the list and keeps showing the current items meanwhile
 * - deleteItem(id) removes the item; an item that is already gone (404) is removed too
 * - deletingIds: ids with a delete in progress; deleteError: { id, message } of the last failed delete
 * - deletedIds: ids deleted in this session (lets an answer mark sources that no longer exist)
 */
export function useItems() {
  const [items, setItems] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState(null);
  const [deletingIds, setDeletingIds] = useState(() => new Set());
  const [deleteError, setDeleteError] = useState(null);
  const [deletedIds, setDeletedIds] = useState(() => new Set());

  const refresh = useCallback(async () => {
    setStatus('loading');
    try {
      const data = await listItems();
      setItems(data);
      setError(null);
      setStatus('ready');
    } catch (err) {
      setError(err);
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const removeItem = useCallback((id) => {
    setItems((current) => current.filter((item) => item.id !== id));
    setDeletedIds((current) => new Set(current).add(id));
  }, []);

  const deleteItem = useCallback(async (id) => {
    setDeleteError(null);
    setDeletingIds((current) => new Set(current).add(id));
    try {
      await deleteItemRequest(id);
      removeItem(id);
    } catch (err) {
      if (err.status === 404) {
        removeItem(id);
      } else {
        setDeleteError({ id, message: err.message });
      }
    } finally {
      setDeletingIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  }, [removeItem]);

  return { items, status, error, refresh, deleteItem, deletingIds, deleteError, deletedIds };
}
