import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { isValidObjectId } from "../utils/validate.js";

export async function auth(req, res, next) {
  try {
    const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return res.status(401).json({ message: "Sign in required" });
    const payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
    if (!isValidObjectId(payload?.id)) return res.status(401).json({ message: "Invalid or expired session" });
    const user = await User.findById(payload.id).select("-passwordHash");
    if (!user || !user.active) return res.status(401).json({ message: "Account unavailable" });
    req.user = user;
    next();
  } catch (err) {
    if (err?.name === "TokenExpiredError") {
      return res.status(401).json({ message: "Your session expired. Please sign in again." });
    }
    return res.status(401).json({ message: "Invalid or expired session" });
  }
}
export const allow =
  (...roles) =>
  (req, res, next) =>
    roles.includes(req.user.role) ? next() : res.status(403).json({ message: "Permission denied" });
