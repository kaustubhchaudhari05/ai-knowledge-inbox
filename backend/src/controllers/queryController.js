export function createQueryController({ queryService }) {
  return {
    async query(req, res) {
      const { answer, sources } = await queryService.answer(req.validatedBody.question, { requestId: req.id });
      res.json({ answer, sources });
    },
  };
}
