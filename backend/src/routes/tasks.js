import { Router } from "express";
import Task from "../models/Task.js";
import User from "../models/User.js";
import SheetLock from "../models/SheetLock.js";
import { auth, allow } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { logActivity } from "../middleware/audit.js";
import { localDate, effectiveLocked } from "../utils/date.js";
import { TASK_STATUSES, isValidDate, validMinutes, normalizeTime } from "../utils/validate.js";

const r = Router();
r.use(auth);

const TEXT_FIELDS = ["title", "category", "withPeople"];

function lockState(lock) {
  return lock
    ? { locked: lock.locked, manualOverride: lock.manualOverride, reason: lock.reason }
    : null;
}

async function findLock(date) {
  return SheetLock.findOne({ date });
}

r.get(
  "/suggestions",
  asyncHandler(async (req, res) => {
    const category = String(req.query.category || "").trim();
    let ownerId = req.user._id;

    if (["admin", "ceo"].includes(req.user.role) && req.query.userId) {
      const employee = await User.findById(req.query.userId).select("_id");
      if (!employee) return res.status(404).json({ message: "Selected employee not found." });
      ownerId = employee._id;
    }

    const match = { user: ownerId };
    if (category) {
      // Treat legacy rows without a category as Assignment, matching the model default.
      match.category = category === "Assignment" ? { $in: ["Assignment", "", null] } : category;
    }

    const rows = await Task.aggregate([
      { $match: match },
      { $sort: { date: -1, createdAt: -1 } },
      {
        $group: {
          _id: { $toLower: { $trim: { input: "$title" } } },
          title: { $first: "$title" },
          count: { $sum: 1 },
          lastUsed: { $first: "$date" }
        }
      },
      { $sort: { count: -1, lastUsed: -1, title: 1 } },
      { $limit: 500 }
    ]);

    res.json({
      suggestions: rows.map(({ title, count, lastUsed }) => ({ title, count, lastUsed }))
    });
  })
);

r.get(
  "/",
  asyncHandler(async (req, res) => {
    const date = req.query.date || localDate();
    if (!isValidDate(date)) return res.status(400).json({ message: "Date must use YYYY-MM-DD." });

    const filter = { date };
    if (!["admin", "ceo"].includes(req.user.role)) {
      filter.user = req.user._id;
    } else if (req.query.userId) {
      filter.user = req.query.userId;
    }

    const tasks = await Task.find(filter)
      .populate("user", "name department")
      .populate("project", "projectNumber title")
      .sort({ createdAt: 1 });
    const lock = await findLock(date);

    res.json({
      date,
      tasks,
      locked: effectiveLocked(date, lock),
      lock: lockState(lock)
    });
  })
);

r.post(
  "/",
  asyncHandler(async (req, res) => {
    const date = req.body.date || localDate();
    if (!isValidDate(date)) return res.status(400).json({ message: "Date must use YYYY-MM-DD." });

    const lock = await findLock(date);
    if (req.user.role !== "admin" && effectiveLocked(date, lock)) {
      return res.status(423).json({ message: "This planning sheet is locked." });
    }
    if (req.user.role === "admin" && lock?.locked) {
      return res.status(423).json({ message: "Unlock the selected sheet before adding tasks." });
    }

    const { title, category, startTime, endTime, withPeople, project, status } = req.body;
    const minutes = validMinutes(req.body.plannedMinutes);
    if (!title?.trim() || minutes === null) {
      return res.status(400).json({ message: "Task title and planned minutes (whole number 1–1440) are required." });
    }
    if (status !== undefined && !TASK_STATUSES.includes(status)) {
      return res.status(400).json({ message: "Invalid task status." });
    }
    const start = normalizeTime(startTime);
    const end = normalizeTime(endTime);
    if (start === null || end === null) {
      return res
        .status(400)
        .json({ message: "Times must use HH:MM (24-hour) or h:mm AM/PM format." });
    }

    let owner = req.user._id;
    if (req.user.role === "admin" && req.body.userId) {
      const u = await User.findById(req.body.userId);
      if (!u) return res.status(404).json({ message: "Selected employee not found." });
      owner = u._id;
    }

    const task = await Task.create({
      user: owner,
      date,
      title: title.trim(),
      category: category || "Assignment",
      plannedMinutes: minutes,
      startTime: start,
      endTime: end,
      withPeople: withPeople || "",
      project: project || null,
      ...(status !== undefined ? { status } : {})
    });

    res.status(201).json({ task });
  })
);

r.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const t = await Task.findById(req.params.id);
    if (!t) return res.sendStatus(404);
    if (String(t.user) !== String(req.user._id) && req.user.role !== "admin") {
      return res.sendStatus(403);
    }

    const currentLock = await findLock(t.date);
    if (req.user.role !== "admin" && effectiveLocked(t.date, currentLock)) {
      return res.status(423).json({ message: "Sheet is locked." });
    }

    const targetDate = req.body.date !== undefined ? req.body.date : t.date;
    if (!isValidDate(targetDate)) return res.status(400).json({ message: "Date must use YYYY-MM-DD." });

    if (targetDate !== t.date) {
      const targetLock = await findLock(targetDate);
      if (req.user.role !== "admin" && effectiveLocked(targetDate, targetLock)) {
        return res.status(423).json({ message: "Target sheet is locked." });
      }
      if (req.user.role === "admin" && targetLock?.locked) {
        return res.status(423).json({ message: "Unlock the target sheet before moving a task." });
      }
      t.date = targetDate;
    }

    for (const key of TEXT_FIELDS) {
      if (req.body[key] !== undefined) t[key] = String(req.body[key]).trim();
    }

    for (const key of ["startTime", "endTime"]) {
      if (req.body[key] !== undefined) {
        const normalized = normalizeTime(req.body[key]);
        if (normalized === null) {
          return res.status(400).json({ message: "Times must use HH:MM (24-hour) or h:mm AM/PM format." });
        }
        t[key] = normalized;
      }
    }

    if (req.body.plannedMinutes !== undefined) {
      const minutes = validMinutes(req.body.plannedMinutes);
      if (minutes === null) {
        return res.status(400).json({ message: "Planned minutes must be a whole number from 1 to 1440." });
      }
      t.plannedMinutes = minutes;
    }

    if (req.body.status !== undefined) {
      if (!TASK_STATUSES.includes(req.body.status)) {
        return res.status(400).json({ message: "Invalid task status." });
      }
      t.status = req.body.status;
    }

    if (req.body.project !== undefined) {
      t.project = req.body.project || null;
    }

    if (req.user.role === "admin" && (req.body.userId !== undefined || req.body.user !== undefined)) {
      const ownerId = req.body.userId || req.body.user;
      const u = await User.findById(ownerId);
      if (!u) return res.status(404).json({ message: "Selected employee not found." });
      t.user = u._id;
    }

    // Normalise legacy values (e.g. "09:10 am") whenever the task is saved.
    if (t.isModified("startTime") || t.isModified("endTime")) {
      const start = normalizeTime(t.startTime);
      const end = normalizeTime(t.endTime);
      if (start === null || end === null) {
        return res.status(400).json({ message: "Times must use HH:MM (24-hour) or h:mm AM/PM format." });
      }
      t.startTime = start;
      t.endTime = end;
    }
    if (!t.title?.trim()) return res.status(400).json({ message: "Task title is required." });
    t.title = t.title.trim();

    await t.save();
    logActivity("Task updated", {
      userId: String(req.user._id),
      taskId: String(t._id),
      date: t.date
    });
    res.json({ task: t });
  })
);

r.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const t = await Task.findById(req.params.id);
    if (!t) return res.sendStatus(404);
    if (String(t.user) !== String(req.user._id) && req.user.role !== "admin") {
      return res.sendStatus(403);
    }

    const lock = await findLock(t.date);
    if (req.user.role !== "admin" && effectiveLocked(t.date, lock)) {
      return res.status(423).json({ message: "Sheet is locked." });
    }

    await t.deleteOne();
    logActivity("Task deleted", {
      userId: String(req.user._id),
      taskId: String(t._id),
      date: t.date
    });
    res.sendStatus(204);
  })
);

r.post(
  "/lock/:date",
  allow("admin"),
  asyncHandler(async (req, res) => {
    if (!isValidDate(req.params.date)) return res.status(400).json({ message: "Date must use YYYY-MM-DD." });
    const lock = await SheetLock.findOneAndUpdate(
      { date: req.params.date },
      {
        $set: {
          locked: true,
          manualOverride: true,
          lockedAt: new Date(),
          lockedBy: req.user._id,
          reason: "Locked by administrator"
        }
      },
      { upsert: true, new: true }
    );
    logActivity("Sheet locked", { userId: String(req.user._id), date: req.params.date });
    res.json({ lock });
  })
);

r.post(
  "/unlock/:date",
  allow("admin"),
  asyncHandler(async (req, res) => {
    if (!isValidDate(req.params.date)) return res.status(400).json({ message: "Date must use YYYY-MM-DD." });
    const lock = await SheetLock.findOneAndUpdate(
      { date: req.params.date },
      {
        $set: { locked: false, manualOverride: true, reason: "Unlocked by administrator" },
        $unset: { lockedAt: 1, lockedBy: 1 }
      },
      { upsert: true, new: true }
    );
    logActivity("Sheet unlocked", { userId: String(req.user._id), date: req.params.date });
    res.json({ lock });
  })
);

export default r;
