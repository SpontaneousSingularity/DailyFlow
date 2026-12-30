import { Router } from "express";
import mongoose from "mongoose";
import Task from "../models/Task.js";
import User from "../models/User.js";
import SheetLock from "../models/SheetLock.js";
import WorkRequest from "../models/WorkRequest.js";
import Notification from "../models/Notification.js";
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

async function resolveWithUser(withUserId, ownerId) {
  const id = String(withUserId || "").trim();
  if (!id) return { user: null };
  if (!mongoose.isValidObjectId(id) || String(ownerId) === id) {
    return { error: "Select another active person to work with." };
  }
  const user = await User.findOne({ _id: id, active: true }).select("_id name");
  if (!user) return { error: "Selected person was not found or is inactive." };
  return { user };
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
      .populate("withUsers", "name department")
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
    if (effectiveLocked(date, lock)) {
      return res.status(423).json({ message: "This planning sheet is locked. Unlock it before adding tasks." });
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

    // Admin department-wide tasks create an individual task entry for every active member.
    if (req.body.departmentId !== undefined) {
      if (req.user.role !== "admin") return res.status(403).json({ message: "Only admins can assign tasks to a whole department." });
      const departmentName = String(req.body.departmentName || "").trim();
      if (!departmentName) return res.status(400).json({ message: "Department name is required." });
      const members = await User.find({ department: departmentName, active: true }).select("_id");
      if (!members.length) return res.status(400).json({ message: "There are no active employees in this department." });
      const docs = members.map((member) => ({
        user: member._id, date, title: title.trim(), category: category || "Assignment",
        plannedMinutes: minutes, startTime: start, endTime: end, withPeople: withPeople || "",
        withUsers: [], project: project || null, ...(status !== undefined ? { status } : {})
      }));
      const created = await Task.insertMany(docs);
      await Notification.insertMany(members.map((member) => ({
        user: member._id,
        title: "New department task",
        message: `A task "${title.trim()}" has been assigned to your department (${departmentName}) for ${date}.`,
        type: "department-task"
      })));
      logActivity("Department-wide task assigned", {
        userId: String(req.user._id), department: departmentName, taskCount: created.length, date
      });
      return res.status(201).json({ tasks: created, departmentWide: true, assignedCount: created.length, department: departmentName });
    }

    let owner = req.user._id;
    if (req.user.role === "admin" && req.body.userId) {
      const u = await User.findById(req.body.userId);
      if (!u) return res.status(404).json({ message: "Selected employee not found." });
      owner = u._id;
    }

    const withLookup = await resolveWithUser(req.body.withUserId, owner);
    if (withLookup.error) return res.status(400).json({ message: withLookup.error });
    const withUser = withLookup.user;

    const task = await Task.create({
      user: owner,
      date,
      title: title.trim(),
      category: category || "Assignment",
      plannedMinutes: minutes,
      startTime: start,
      endTime: end,
      withPeople: withPeople || "",
      withUsers: withUser ? [withUser._id] : [],
      project: project || null,
      ...(status !== undefined ? { status } : {})
    });

    let request = null;
    if (withUser) {
      try {
        request = await WorkRequest.create({
          task: task._id,
          from: owner,
          to: withUser._id,
          status: "Pending"
        });
      } catch (e) {
        await task.deleteOne();
        throw e;
      }
      logActivity("Work request sent", {
        userId: String(req.user._id),
        requestId: String(request._id),
        taskId: String(task._id),
        to: String(withUser._id)
      });
    }

    res.status(201).json({
      task,
      requestSent: Boolean(request),
      requestedWith: withUser ? { id: withUser._id, name: withUser.name } : null
    });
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

    const oldOwnerId = String(t.user);
    const currentLock = await findLock(t.date);
    const sheetLocked = effectiveLocked(t.date, currentLock);

    if (sheetLocked) {
      const payload = req.body && typeof req.body === "object" ? req.body : {};
      const keys = Object.keys(payload).filter((key) => payload[key] !== undefined);
      if (keys.some((key) => key !== "status")) {
        return res.status(423).json({ message: "This planning sheet is locked. Only task status can be changed." });
      }
      if (payload.status === undefined) {
        return res.status(400).json({ message: "Select a task status." });
      }
      if (!TASK_STATUSES.includes(payload.status)) {
        return res.status(400).json({ message: "Invalid task status." });
      }
      t.status = payload.status;
      await t.save();
      logActivity("Task status updated", {
        userId: String(req.user._id),
        taskId: String(t._id),
        date: t.date
      });
      return res.json({ task: t, requestSent: false, requestedWith: null });
    }

    const targetDate = req.body.date !== undefined ? req.body.date : t.date;
    if (!isValidDate(targetDate)) return res.status(400).json({ message: "Date must use YYYY-MM-DD." });

    if (targetDate !== t.date) {
      const targetLock = await findLock(targetDate);
      if (effectiveLocked(targetDate, targetLock)) {
        return res.status(423).json({ message: "Target sheet is locked. Unlock it before moving a task." });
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

    const finalOwnerId = String(t.user);
    const currentTargetId = t.withUsers?.[0] ? String(t.withUsers[0]) : "";
    let requestToCreate = null;

    if (req.body.withUserId !== undefined) {
      const newTargetId = String(req.body.withUserId || "").trim();
      if (newTargetId && newTargetId === finalOwnerId) {
        return res.status(400).json({ message: "Select another person to work with." });
      }
      if (newTargetId !== currentTargetId) {
        let newTarget = null;
        if (newTargetId) {
          const lookup = await resolveWithUser(newTargetId, finalOwnerId);
          if (lookup.error) return res.status(400).json({ message: lookup.error });
          newTarget = lookup.user;
        }

        await WorkRequest.updateMany(
          {
            task: t._id,
            status: "Pending",
            ...(newTarget ? { to: { $ne: newTarget._id } } : {})
          },
          { $set: { status: "Cancelled", respondedAt: new Date() } }
        );
        t.withUsers = newTarget ? [newTarget._id] : [];

        if (newTarget) {
          const existing = await WorkRequest.exists({
            task: t._id,
            to: newTarget._id,
            status: "Pending"
          });
          if (!existing) requestToCreate = newTarget;
        }
      }
    }

    if (finalOwnerId !== oldOwnerId) {
      if ((t.withUsers || []).some((id) => String(id) === finalOwnerId)) {
        await WorkRequest.updateMany(
          { task: t._id, status: "Pending" },
          { $set: { status: "Cancelled", respondedAt: new Date() } }
        );
        t.withUsers = (t.withUsers || []).filter((id) => String(id) !== finalOwnerId);
        requestToCreate = null;
      } else {
        await WorkRequest.updateMany(
          { task: t._id, status: "Pending" },
          { $set: { from: t.user } }
        );
      }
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

    let requestedWith = null;
    if (requestToCreate) {
      const target = await User.findOne({ _id: requestToCreate, active: true }).select("_id name");
      if (target) {
        const existing = await WorkRequest.exists({
          task: t._id,
          to: target._id,
          status: "Pending"
        });
        if (!existing) {
          const request = await WorkRequest.create({
            task: t._id,
            from: t.user,
            to: target._id,
            status: "Pending"
          });
          requestedWith = { id: target._id, name: target.name };
          logActivity("Work request sent", {
            userId: String(req.user._id),
            requestId: String(request._id),
            taskId: String(t._id),
            to: String(target._id)
          });
        }
      }
    }

    logActivity("Task updated", {
      userId: String(req.user._id),
      taskId: String(t._id),
      date: t.date
    });
    res.json({ task: t, requestSent: Boolean(requestedWith), requestedWith });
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
    if (effectiveLocked(t.date, lock)) {
      return res.status(423).json({ message: "This planning sheet is locked. Unlock it before deleting tasks." });
    }

    await WorkRequest.updateMany(
      { task: t._id, status: "Pending" },
      { $set: { status: "Cancelled", respondedAt: new Date() } }
    );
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
