import crypto from "crypto";
import { Router } from "express";
import Task from "../models/Task.js";
import User from "../models/User.js";
import Project from "../models/Project.js";
import { auth, allow } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { logActivity } from "../middleware/audit.js";
import { sensitiveLimiter } from "../middleware/rateLimit.js";
import {
  TASK_CATEGORIES,
  TASK_STATUSES,
  LIMITS,
  isPlainObject,
  isValidDate,
  isValidObjectId,
  isValidTimeRange,
  normalizeTime
} from "../utils/validate.js";

const r = Router();
r.use(auth, allow("admin", "ceo"));

const MAX_IMPORT_ROWS = 10000;
const COLUMNS = [
  "date",
  "employeeName",
  "employeeEmail",
  "department",
  "title",
  "plannedMinutes",
  "category",
  "startTime",
  "endTime",
  "withPeople",
  "status",
  "projectNumber",
  "projectTitle"
];

/** Escapes a CSV cell and neutralises spreadsheet formula injection. */
export function csvCell(value) {
  const raw = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Key used to skip exact duplicate tasks both inside an upload and against the database. */
export function importKey(item) {
  return [
    String(item.user),
    item.date,
    String(item.title || "").toLowerCase(),
    item.plannedMinutes,
    item.startTime || "",
    item.endTime || "",
    item.category || "",
    item.project ? String(item.project) : ""
  ].join("|");
}

r.get(
  "/export.csv",
  asyncHandler(async (req, res) => {
    const { dateFrom, dateTo, userId } = req.query;
    if (dateFrom && !isValidDate(dateFrom)) return res.status(400).json({ message: "dateFrom must use YYYY-MM-DD." });
    if (dateTo && !isValidDate(dateTo)) return res.status(400).json({ message: "dateTo must use YYYY-MM-DD." });

    const filter = {};
    if (dateFrom || dateTo) {
      filter.date = {};
      if (dateFrom) filter.date.$gte = dateFrom;
      if (dateTo) filter.date.$lte = dateTo;
    }
    if (userId) {
      if (typeof userId !== "string" || !isValidObjectId(userId)) {
        return res.status(400).json({ message: "Select a valid employee." });
      }
      filter.user = userId.trim();
    }
    if (dateFrom && dateTo && dateFrom > dateTo) {
      return res.status(400).json({ message: "Start date must be on or before end date." });
    }

    const tasks = await Task.find(filter)
      .populate("user", "name email department")
      .populate("withUsers", "name")
      .populate("project", "projectNumber title")
      .sort({ date: 1, createdAt: 1 })
      .lean();

    const lines = [
      COLUMNS.join(","),
      ...tasks.map((t) => {
        const withPeople = [
          ...(t.withUsers || []).map((u) => u?.name).filter(Boolean),
          String(t.withPeople || "").trim()
        ]
          .filter(Boolean)
          .join(", ");
        return [
          t.date,
          t.user?.name,
          t.user?.email,
          t.user?.department,
          t.title,
          t.plannedMinutes,
          t.category,
          t.startTime,
          t.endTime,
          withPeople,
          t.status,
          t.project?.projectNumber,
          t.project?.title
        ]
          .map(csvCell)
          .join(",");
      })
    ];

    const filename = `DailyFlow_Export_${dateFrom || "all"}_to_${dateTo || "all"}.csv`;
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send("\uFEFF" + lines.join("\r\n"));
  })
);

r.post(
  "/import",
  sensitiveLimiter,
  allow("admin"),
  asyncHandler(async (req, res) => {
    const rows = req.body?.records;
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ message: "Upload a CSV containing at least one task row." });
    }
    if (rows.length > MAX_IMPORT_ROWS) {
      return res.status(400).json({ message: "Import is limited to 10,000 rows per batch." });
    }

    const [users, projects] = await Promise.all([
      User.find({}).select("name email department active").lean(),
      Project.find({}).select("projectNumber title").lean()
    ]);

    const byEmail = new Map(users.map((u) => [u.email.toLowerCase(), u]));
    const byName = new Map(users.map((u) => [u.name.trim().toLowerCase(), u]));
    const projectByKey = new Map(
      projects.flatMap((p) => [
        [String(p.projectNumber || "").toLowerCase(), p],
        [String(p.title || "").toLowerCase(), p]
      ])
    );

    const valid = [];
    const issues = [];

    rows.forEach((row, i) => {
      const line = i + 2; // +1 for header row, +1 for 1-based counting
      if (!isPlainObject(row)) {
        issues.push({ row: line, message: "Row must be a task record." });
        return;
      }
      const field = (key) => (typeof row[key] === "string" || typeof row[key] === "number" ? String(row[key]).trim() : "");
      const date = field("date");
      const titleText = [row.title, row.task, row.taskDetail].map((v) => (typeof v === "string" ? v.trim() : "")).find(Boolean) || "";
      const rawMins = row.plannedMinutes ?? row.durationInMin ?? row.duration;
      const mins = typeof rawMins === "number" ? rawMins : Number(String(rawMins ?? "").trim());
      const email = (field("employeeEmail") || field("email")).toLowerCase();
      const name = (field("employeeName") || field("employee") || field("staff") || field("name")).toLowerCase();
      const owner = (email && byEmail.get(email)) || (name && byName.get(name));

      if (!isValidDate(date)) {
        issues.push({ row: line, message: "Date must use YYYY-MM-DD." });
        return;
      }
      if (!titleText) {
        issues.push({ row: line, message: "Task description is missing." });
        return;
      }
      if (titleText.length > LIMITS.title) {
        issues.push({ row: line, message: `Task description must be ${LIMITS.title} characters or less.` });
        return;
      }
      if (!Number.isInteger(mins) || mins < 1 || mins > 1440) {
        issues.push({ row: line, message: "Planned minutes must be a whole number from 1 to 1440." });
        return;
      }
      if (!owner) {
        issues.push({ row: line, message: "Employee not found. Create or correct the employee account first." });
        return;
      }
      if (!owner.active) {
        issues.push({ row: line, message: `Employee account is inactive: ${owner.name}.` });
        return;
      }

      const startTime = normalizeTime(row.startTime);
      const endTime = normalizeTime(row.endTime);
      if (startTime === null || endTime === null) {
        issues.push({ row: line, message: "Times must use HH:MM or h:mm AM/PM format." });
        return;
      }
      if (!isValidTimeRange(startTime, endTime)) {
        issues.push({ row: line, message: "End time must be after start time." });
        return;
      }
      const rawCategory = field("category") || "Assignment";
      if (!TASK_CATEGORIES.includes(rawCategory)) {
        issues.push({ row: line, message: "Task category is not valid." });
        return;
      }
      const withPeople = (field("withPeople") || field("people"));
      if (withPeople.length > LIMITS.withPeople) {
        issues.push({ row: line, message: `Other people / team must be ${LIMITS.withPeople} characters or less.` });
        return;
      }
      const projectNumber = field("projectNumber");
      const projectTitle = field("projectTitle");
      if (projectNumber.length > LIMITS.projectNumber || projectTitle.length > LIMITS.projectTitle) {
        issues.push({ row: line, message: "Project number or title is too long." });
        return;
      }
      const rawStatus = field("status");
      if (rawStatus && !TASK_STATUSES.includes(rawStatus)) {
        issues.push({ row: line, message: "Task status is not valid." });
        return;
      }

      const projectKey = (projectNumber || projectTitle || field("project")).toLowerCase();
      const project = projectKey ? projectByKey.get(projectKey) || null : null;

      valid.push({
        user: owner._id,
        date,
        title: titleText,
        plannedMinutes: mins,
        category: rawCategory,
        startTime,
        endTime,
        withPeople,
        status: rawStatus || "Planned",
        project: project ? project._id : null
      });
    });

    // Skip duplicates repeated inside this upload.
    const seen = new Set();
    const candidates = [];
    for (const item of valid) {
      const key = importKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push(item);
    }

    // Skip duplicates that already exist in the database.
    const dates = [...new Set(candidates.map((x) => x.date))];
    const ids = [...new Set(candidates.map((x) => String(x.user)))];
    const existing = dates.length
      ? await Task.find({ date: { $in: dates }, user: { $in: ids } })
          .select("user date title plannedMinutes startTime endTime category project")
          .lean()
      : [];
    const existingKeys = new Set(existing.map((t) => importKey({ ...t, user: String(t.user) })));
    const fresh = candidates.filter((t) => !existingKeys.has(importKey(t)));

    const batchId = crypto.randomUUID();
    if (fresh.length) {
      await Task.insertMany(
        fresh.map((task) => ({ ...task, importBatch: batchId })),
        { ordered: false }
      );
    }

    const duplicates = valid.length - fresh.length;
    logActivity("CSV imported", {
      userId: String(req.user._id),
      batchId: fresh.length ? batchId : null,
      received: rows.length,
      created: fresh.length,
      duplicates,
      invalid: issues.length
    });

    res.json({
      batchId: fresh.length ? batchId : null,
      received: rows.length,
      created: fresh.length,
      duplicates,
      invalid: issues.length,
      issues: issues.slice(0, 100),
      message: `Imported ${fresh.length} task(s). Skipped ${duplicates} duplicate(s) and ${issues.length} invalid row(s).`
    });
  })
);

r.get(
  "/import/batches",
  asyncHandler(async (req, res) => {
    const batches = await Task.aggregate([
      { $match: { importBatch: { $ne: null } } },
      {
        $group: {
          _id: "$importBatch",
          count: { $sum: 1 },
          createdAt: { $max: "$createdAt" },
          dateFrom: { $min: "$date" },
          dateTo: { $max: "$date" }
        }
      },
      { $sort: { createdAt: -1 } },
      { $limit: 15 }
    ]);
    res.json({
      batches: batches.map((b) => ({
        batchId: b._id,
        count: b.count,
        createdAt: b.createdAt,
        dateFrom: b.dateFrom,
        dateTo: b.dateTo
      }))
    });
  })
);

r.delete(
  "/import/batches/:batchId",
  allow("admin"),
  asyncHandler(async (req, res) => {
    const batchId = req.params.batchId;
    if (typeof batchId !== "string" || !/^[0-9a-f-]{36}$/i.test(batchId)) {
      return res.status(400).json({ message: "Invalid import batch." });
    }

    const result = await Task.deleteMany({ importBatch: batchId });
    logActivity("Import batch undone", {
      userId: String(req.user._id),
      batchId,
      deleted: result.deletedCount
    });
    res.json({
      deleted: result.deletedCount,
      message: `Removed ${result.deletedCount} imported task(s).`
    });
  })
);

export default r;
