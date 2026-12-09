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

/** Same for route params: stores `validator(req.params)` in req.validatedParams. */
export function validateParams(validator) {
  return (req, res, next) => {
    req.validatedParams = validator(req.params);
    next();
  };
}
