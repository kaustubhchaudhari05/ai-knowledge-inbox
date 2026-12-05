export function createIngestController({ ingestionService }) {
  return {
    async ingest(req, res) {
      const item = await ingestionService.ingest(req.validatedBody, { requestId: req.id });
      res.status(201).json(item);
    },
  };
}
