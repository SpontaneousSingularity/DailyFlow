import RateLimit from 'express-rate-limit';

export const loginLimiter = RateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 login attempts per window
  message: { message: "Too many login attempts. Please try again after 15 minutes." },
  standardHeaders: true, // Return rate limit info in `RateLimit-Limit` and `RateLimit-Remaining` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
});

export const apiLimiter = RateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 100,
  message: { message: "Too many requests from this IP, please try again after an hour." },
  standardHeaders: true,
  legacyHeaders: false,
});
