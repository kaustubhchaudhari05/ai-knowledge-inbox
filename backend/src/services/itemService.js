import { NotFoundError } from '../utils/errors.js';

/** Saved items: list, details and deletion. */
export function createItemService({ itemRepository, logger }) {
  function notFound(id) {
    return new NotFoundError(`Item ${id} not found`);
  }

  return {
    listItems() {
      return itemRepository.findAll();
    },

    getItem(id) {
      const item = itemRepository.findDetailsById(id);
      if (!item) throw notFound(id);
      return item;
    },

    deleteItem(id, { requestId } = {}) {
      if (!itemRepository.deleteById(id)) throw notFound(id);
      logger.info('item deleted', { requestId, itemId: id });
    },
  };
}
