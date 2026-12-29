import { rateLimit } from "express-rate-limit";

export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 10, // failed attempts per window per IP
  skipSuccessfulRequests: true, // successful sign-ins do not count against the limit
  message: { message: "Too many login attempts. Please try again after 15 minutes." },
  standardHeaders: true,
  legacyHeaders: false
});

export const apiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  limit: 1000,
  message: { message: "Too many requests from this IP, please try again after an hour." },
  standardHeaders: true,
  legacyHeaders: false
});
