import mongoose from "mongoose";

export function logActivity(activity, details = {}) {
  // In a real deployment this would write to an audit log collection/ELK.
  // For now we simply console.log; the admin can also persist this later.
  const timestamp = new Date().toISOString();
  console.log(`[AUDIT] ${timestamp} ${activity} | userId=${details.userId} | ip=${details.ip} | userAgent=${details.userAgent}`);
}

export function auditRequest(req, res, next) {
  const userId = req.user?.id || null;
  const ip = req.ip || req.socket?.remoteAddress || null;
  const ua = req.get("User-Agent") || null;
  // log after request completes
  res.on("finish", () => {
    logActivity(`${req.method} ${req.path}`, { userId, ip, userAgent: ua, status: res.statusCode });
  });
  next();
}
