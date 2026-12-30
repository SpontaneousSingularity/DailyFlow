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
import notificationRoutes from "./src/routes/notifications.js";
import reportRoutes from "./src/routes/reports.js";
import dataRoutes from "./src/routes/data.js";
import { startLockScheduler } from "./src/services/lockScheduler.js";
import { notFound, errorHandler } from "./src/middleware/error.js";
import { auditRequest } from "./src/middleware/audit.js";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY));

const allowedOrigins = (process.env.CLIENT_ORIGIN || "")
  .split(",")
  .map((s) => s.trim().replace(/\/$/, ""))
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins.length ? allowedOrigins : true
  })
);
app.use(express.json({ limit: "10mb" }));
app.use(auditRequest);

app.get("/api/health", (_, res) => res.json({ ok: true, service: "DailyFlow API" }));
app.use("/api/auth", authRoutes);
app.use("/api/tasks", taskRoutes);
app.use("/api/task-templates", taskTemplateRoutes);
app.use("/api/requests", requestRoutes);
app.use("/api/projects", projectRoutes);
app.use("/api/users", userRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/departments", departmentRoutes);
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
