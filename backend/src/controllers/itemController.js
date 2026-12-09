export function createItemController({ itemService }) {
  return {
    listItems(req, res) {
      res.json(itemService.listItems());
    },

    getItem(req, res) {
      res.json(itemService.getItem(req.validatedParams.id));
    },

    deleteItem(req, res) {
      itemService.deleteItem(req.validatedParams.id, { requestId: req.id });
      res.status(204).end();
    },
  };
}
