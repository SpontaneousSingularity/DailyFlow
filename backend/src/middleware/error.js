export function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

export function notFound(req, res) {
  res.status(404).json({ message: "Not found." });
}

/**
 * Central error handler. Only deliberately written, user-safe validation messages
 * leave route handlers; all unexpected/raw database/parser errors are logged here
 * and replaced with generic messages so internal details are never exposed.
 */
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err?.type === "entity.too.large") {
    return res.status(413).json({ message: "Request is too large." });
  }
  if (err?.type === "entity.parse.failed") {
    console.warn("[API bad request]", { method: req.method, path: req.path, name: err.name });
    return res.status(400).json({ message: "Invalid request body." });
  }
  if (err?.name === "ValidationError" || err?.name === "CastError") {
    console.warn("[API invalid input]", {
      method: req.method,
      path: req.path,
      name: err.name,
      field: err.path || null
    });
    return res.status(400).json({ message: "Invalid input. Please check the form and try again." });
  }
  if (err?.code === 11000) {
    return res.status(409).json({ message: "A record with this unique value already exists." });
  }

  console.error("[API error]", {
    method: req.method,
    path: req.path,
    name: err?.name || "Error",
    message: err?.message || "Unknown error"
  });
  return res.status(500).json({ message: "An unexpected server error occurred." });
}
