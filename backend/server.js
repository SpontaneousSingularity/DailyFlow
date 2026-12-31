import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import dotenv from "dotenv";
import authRoutes from "./src/routes/auth.js";
import taskRoutes from "./src/routes/tasks.js";
import taskTemplateRoutes from "./src/routes/taskTemplates.js";
import requestRoutes from "./src/routes/requests.js";
import projectRoutes from "./src/routes/projects.js";
import userRoutes from "./src/routes/users.js";
import profileRoutes from "./src/routes/profile.js";
import departmentRoutes from "./src/routes/departments.js";
import companyRoutes from "./src/routes/companies.js";
import notificationRoutes from "./src/routes/notifications.js";
import reportRoutes from "./src/routes/reports.js";
import dataRoutes from "./src/routes/data.js";
import { startLockScheduler } from "./src/services/lockScheduler.js";
import { notFound, errorHandler } from "./src/middleware/error.js";
import { auditRequest } from "./src/middleware/audit.js";
import { apiLimiter } from "./src/middleware/rateLimit.js";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

const trustProxy = Number(process.env.TRUST_PROXY);
if (Number.isInteger(trustProxy) && trustProxy > 0) app.set("trust proxy", trustProxy);
app.disable("x-powered-by");
app.set("json escape", true);
mongoose.set("strictQuery", true);

const allowedOrigins = (process.env.CLIENT_ORIGIN || "")
  .split(",")
  .map((s) => s.trim().replace(/\/$/, ""))
  .filter(Boolean);

const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  `connect-src 'self'${allowedOrigins.length ? ` ${allowedOrigins.join(" ")}` : ""}`
].join("; ");

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Content-Security-Policy", contentSecurityPolicy);
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});

app.use(
  cors({
    origin(origin, callback) {
      // Same-origin requests, curl and health checks do not send an Origin header.
      if (!origin) return callback(null, true);
      const normalized = origin.replace(/\/$/, "");
      return callback(null, allowedOrigins.includes(normalized));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 600
  })
);
app.use(express.json({ limit: "5mb", strict: true }));
app.use((req, res, next) => {
  if (req.body !== undefined && (req.body === null || typeof req.body !== "object" || Array.isArray(req.body))) {
    return res.status(400).json({ message: "Invalid request body." });
  }
  next();
});
app.use(auditRequest);

app.get("/api/health", (_, res) => res.json({ ok: true, service: "DailyFlow API" }));
app.use("/api", apiLimiter);
app.use("/api/auth", authRoutes);
app.use("/api/tasks", taskRoutes);
app.use("/api/task-templates", taskTemplateRoutes);
app.use("/api/requests", requestRoutes);
app.use("/api/projects", projectRoutes);
app.use("/api/users", userRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/departments", departmentRoutes);
app.use("/api/companies", companyRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/data", dataRoutes);
app.use("/api", notFound);

// Serve the production frontend build from the same server when it exists.
const distDir = path.resolve(__dirname, "../frontend/dist");
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(distDir, "index.html")));
}

app.use(errorHandler);

if (process.env.NODE_ENV === "production" && !process.env.JWT_SECRET) {
  console.error("JWT_SECRET is required in production.");
  process.exit(1);
}

const port = process.env.PORT || 5000;
mongoose.connection.on("error", (err) => console.error("MongoDB connection error:", err.message));
mongoose
  .connect(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/dailyflow")
  .then(() => {
    console.log("MongoDB connected");
    startLockScheduler();
    app.listen(port, "0.0.0.0", () => console.log(`DailyFlow API listening on ${port}`));
  })
  .catch((err) => {
    console.error("MongoDB connection failed:", err.message);
    process.exit(1);
  });
