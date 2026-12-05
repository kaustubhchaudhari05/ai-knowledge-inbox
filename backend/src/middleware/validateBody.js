/**
 * Runs `validator(req.body)` and stores the normalised result in
 * req.validatedBody. Validator errors go to the central error handler.
 */
export function validateBody(validator) {
  return (req, res, next) => {
    req.validatedBody = validator(req.body);
    next();
  };
}
