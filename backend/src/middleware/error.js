export function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

export function notFound(req, res) {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
}

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err.name === "ValidationError" || err.name === "CastError" || err.type === "entity.parse.failed") {
    return res.status(400).json({ message: err.message });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ message: "Request payload is too large." });
  }
  if (err.code === 11000) {
    return res.status(409).json({ message: "A record with this unique value already exists." });
  }

  console.error("[API error]", err);
  return res.status(500).json({ message: "An unexpected server error occurred." });
}
