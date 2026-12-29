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
  const userId = req.user?.id || null;
  const ip = req.ip || req.socket?.remoteAddress || null;
  const ua = req.get("User-Agent") || null;
  if (QUIET_PATHS.has(req.originalUrl?.split("?")[0])) return next();

  res.on("finish", () => {
    logActivity(`${req.method} ${req.originalUrl}`, {
      userId,
      ip,
      userAgent: ua,
      status: res.statusCode
    });
  });
  next();
}
