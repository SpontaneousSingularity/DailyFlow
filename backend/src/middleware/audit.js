const QUIET_PATHS = new Set(["/api/health"]);

function formatDetails(details) {
  const { userId, ip, userAgent, ...rest } = details || {};
  const parts = [];
  if (userId) parts.push(`userId=${userId}`);
  if (ip) parts.push(`ip=${ip}`);
  if (userAgent) parts.push(`ua=${userAgent}`);
  if (Object.keys(rest).length) parts.push(JSON.stringify(rest));
  return parts.join(" | ");
}

/** Lightweight structured audit log line. Swap the console call for a DB/ELK sink in production. */
export function logActivity(activity, details = {}) {
  const timestamp = new Date().toISOString();
  console.log(`[AUDIT] ${timestamp} ${activity} | ${formatDetails(details)}`);
}

/** Logs every API request once the response finishes. */
export function auditRequest(req, res, next) {
  const path = req.originalUrl?.split("?")[0];
  if (QUIET_PATHS.has(path)) return next();

  res.on("finish", () => {
    logActivity(`${req.method} ${path}`, {
      userId: req.user?._id ? String(req.user._id) : null,
      ip: req.ip || req.socket?.remoteAddress || null,
      userAgent: req.get("User-Agent") || null,
      status: res.statusCode
    });
  });
  next();
}
