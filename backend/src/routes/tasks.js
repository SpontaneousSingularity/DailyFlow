import { Router } from "express";
import Task from "../models/Task.js";
import User from "../models/User.js";
import SheetLock from "../models/SheetLock.js";
import { auth, allow } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { auditRequest } from "../middleware/audit.js";
import { localDate, effectiveLocked } from "../utils/date.js";

const r = Router();
r.use(auth);

const STATUSES = ["Planned", "In Progress", "Completed", "Not Completed"];

function isValidDate(value) {
  return typeof value === "string"
    && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(`${value}T00:00:00`))
    && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
}

function validMinutes(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 1440 ? n : null;
}

r.get("/", asyncHandler(async (req, res) => {
  const date = req.query.date || localDate();
  if (!isValidDate(date)) return res.status(400).json({ message: "Date must use YYYY-MM-DD." });

  const f = { date };
  if (!["admin", "ceo"].includes(req.user.role)) f.user = req.user._id;
  else if (req.query.userId) f.user = req.query.userId;

  const tasks = await Task.find(f)
    .populate("user", "name department")
    .populate("project", "projectNumber title")
    .sort({ createdAt: 1 });
  const lock = await SheetLock.findOne({ date });
  res.json({ date, tasks, locked: effectiveLocked(date, lock), lock: lock ? { locked: lock.locked, manualOverride: lock.manualOverride, reason: lock.reason } : null });
}));

r.post("/", asyncHandler(async (req, res) => {
  const date = req.body.date || localDate();
  if (!isValidDate(date)) return res.status(400).json({ message: "Date must use YYYY-MM-DD." });

  const lock = await SheetLock.findOne({ date });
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
  if (status !== undefined && !STATUSES.includes(status)) {
    return res.status(400).json({ message: "Invalid task status." });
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
    startTime,
    endTime,
    withPeople,
    project: project || null,
    ...(status !== undefined ? { status } : {})
  });
  res.status(201).json({ task });
}));

r.patch("/:id", asyncHandler(async (req, res) => {
  const t = await Task.findById(req.params.id);
  if (!t) return res.sendStatus(404);
  if (String(t.user) !== String(req.user._id) && req.user.role !== "admin") return res.sendStatus(403);

  const lock = await SheetLock.findOne({ date: t.date });
  if (req.user.role !== "admin" && effectiveLocked(t.date, lock)) {
    return res.status(423).json({ message: "Sheet is locked." });
  }

  const targetDate = req.body.date !== undefined ? req.body.date : t.date;
  if (!isValidDate(targetDate)) return res.status(400).json({ message: "Date must use YYYY-MM-DD." });
  if (targetDate !== t.date) {
    const targetLock = await SheetLock.findOne({ date: targetDate });
    if (req.user.role !== "admin" && effectiveLocked(targetDate, targetLock)) {
      return res.status(423).json({ message: "Target sheet is locked." });
    }
    if (req.user.role === "admin" && targetLock?.locked) {
      return res.status(423).json({ message: "Unlock the target sheet before moving a task." });
    }
    t.date = targetDate;
  }

  for (const k of ["title", "category", "plannedMinutes", "startTime", "endTime", "withPeople", "project", "status"]) {
    if (req.body[k] !== undefined) t[k] = req.body[k];
  }
  if (req.body.plannedMinutes !== undefined) {
    const minutes = validMinutes(req.body.plannedMinutes);
    if (minutes === null) return res.status(400).json({ message: "Planned minutes must be a whole number from 1 to 1440." });
    t.plannedMinutes = minutes;
  }
  if (req.body.status !== undefined && !STATUSES.includes(req.body.status)) {
    return res.status(400).json({ message: "Invalid task status." });
  }
  if (req.user.role === "admin" && (req.body.userId !== undefined || req.body.user !== undefined)) {
    const ownerId = req.body.userId || req.body.user;
    const u = await User.findById(ownerId);
    if (!u) return res.status(404).json({ message: "Selected employee not found." });
    t.user = u._id;
  }
  if (!t.title?.trim()) return res.status(400).json({ message: "Task title is required." });
  t.title = t.title.trim();

  await t.save();
  res.json({ task: t });
}));

r.delete("/:id", asyncHandler(async (req, res) => {
  const t = await Task.findById(req.params.id);
  if (!t) return res.sendStatus(404);
  if (String(t.user) !== String(req.user._id) && req.user.role !== "admin") return res.sendStatus(403);
  const lock = await SheetLock.findOne({ date: t.date });
  if (req.user.role !== "admin" && effectiveLocked(t.date, lock)) {
    return res.status(423).json({ message: "Sheet is locked." });
  }
  auditRequest(req, null, () => {}); // ensure audit runs
  await t.deleteOne();
  res.sendStatus(204);
}));

r.post("/lock/:date", allow("admin"), asyncHandler(async (req, res) => {
  if (!isValidDate(req.params.date)) return res.status(400).json({ message: "Date must use YYYY-MM-DD." });
  const lock = await SheetLock.findOneAndUpdate(
    { date: req.params.date },
    { $set: { locked: true, manualOverride: true, lockedAt: new Date(), lockedBy: req.user._id, reason: "Locked by administrator" } },
    { upsert: true, new: true }
  );
  auditRequest(req, null, () => {}); // ensure audit runs
  res.json({ lock });
}));

r.post("/unlock/:date", allow("admin"), asyncHandler(async (req, res) => {
  if (!isValidDate(req.params.date)) return res.status(400).json({ message: "Date must use YYYY-MM-DD." });
  const lock = await SheetLock.findOneAndUpdate(
    { date: req.params.date },
    { $set: { locked: false, manualOverride: true, reason: "Unlocked by administrator" }, $unset: { lockedAt: 1, lockedBy: 1 } },
    { upsert: true, new: true }
  );
  auditRequest(req, null, () => {}); // ensure audit runs
  res.json({ lock });
}));

export default r;