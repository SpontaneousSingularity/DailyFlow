import { Router } from "express";
import Task from "../models/Task.js";
import User from "../models/User.js";
import Project from "../models/Project.js";
import Department from "../models/Department.js";
import SheetLock from "../models/SheetLock.js";
import WorkRequest from "../models/WorkRequest.js";
import Notification from "../models/Notification.js";
import { auth, allow } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { logActivity } from "../middleware/audit.js";
import { localDate, effectiveLocked } from "../utils/date.js";
import {
  TASK_CATEGORIES,
  TASK_STATUSES,
  LIMITS,
  isValidDate,
  isValidObjectId,
  isValidTimeRange,
  validMinutes,
  normalizeTime
} from "../utils/validate.js";

const r = Router();
r.use(auth);

function lockState(lock) {
  return lock
    ? { locked: lock.locked, manualOverride: lock.manualOverride, reason: lock.reason }
    : null;
}

async function findLock(date) {
  return SheetLock.findOne({ date });
}

function parseCategory(value, fallback = "Assignment") {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value !== "string") return null;
  const category = value.trim();
  return TASK_CATEGORIES.includes(category) ? category : null;
}

async function resolveWithUser(withUserId, ownerId) {
  if (withUserId === undefined || withUserId === null || withUserId === "") return { user: null };
  if (typeof withUserId !== "string") return { error: "Select another active person to work with." };
  const id = withUserId.trim();
  if (!id) return { user: null };
  if (!isValidObjectId(id) || String(ownerId) === id) {
    return { error: "Select another active person to work with." };
  }
  const user = await User.findOne({ _id: id, active: true }).select("_id name");
  if (!user) return { error: "Selected person was not found or is inactive." };
  return { user };
}

async function resolveProject(value) {
  if (value === undefined || value === null || value === "") return { project: null };
  if (typeof value !== "string" || !isValidObjectId(value)) {
    return { error: "Selected project was not found." };
  }
  const project = await Project.findById(value.trim()).select("_id");
  if (!project) return { error: "Selected project was not found." };
  return { project: project._id };
}

r.get(
  "/suggestions",
  asyncHandler(async (req, res) => {
    if (req.query.category !== undefined && typeof req.query.category !== "string") {
      return res.status(400).json({ message: "Invalid task category." });
    }
    const rawCategory = String(req.query.category || "").trim();
    if (rawCategory && !TASK_CATEGORIES.includes(rawCategory)) {
      return res.status(400).json({ message: "Invalid task category." });
    }
    let ownerId = req.user._id;

    if (["admin", "ceo"].includes(req.user.role) && req.query.userId) {
      if (typeof req.query.userId !== "string" || !isValidObjectId(req.query.userId)) {
        return res.status(404).json({ message: "Selected employee not found." });
      }
      const employee = await User.findById(req.query.userId).select("_id");
      if (!employee) return res.status(404).json({ message: "Selected employee not found." });
      ownerId = employee._id;
    }

    const match = { user: ownerId };
    if (rawCategory) {
      // Treat legacy rows without a category as Assignment, matching the model default.
      match.category = rawCategory === "Assignment" ? { $in: ["Assignment", "", null] } : rawCategory;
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
    const date = req.query.date ?? localDate();
    if (!isValidDate(date)) return res.status(400).json({ message: "Date must use YYYY-MM-DD." });

    const filter = { date };
    if (!["admin", "ceo"].includes(req.user.role)) {
      filter.user = req.user._id;
    } else if (req.query.userId) {
      if (typeof req.query.userId !== "string" || !isValidObjectId(req.query.userId)) {
        return res.status(400).json({ message: "Select a valid employee." });
      }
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
    const date = req.body.date ?? localDate();
    if (!isValidDate(date)) return res.status(400).json({ message: "Date must use YYYY-MM-DD." });

    const lock = await findLock(date);
    if (effectiveLocked(date, lock)) {
      return res.status(423).json({ message: "This planning sheet is locked. Unlock it before adding tasks." });
    }

    const { title: rawTitle, startTime, endTime, status } = req.body;
    const minutes = validMinutes(req.body.plannedMinutes);
    if (typeof rawTitle !== "string" || !rawTitle.trim()) {
      return res.status(400).json({ message: "Task detail is required." });
    }
    const title = rawTitle.trim();
    if (title.length > LIMITS.title) {
      return res.status(400).json({ message: `Task detail must be ${LIMITS.title} characters or less.` });
    }
    if (minutes === null) {
      return res.status(400).json({ message: "Planned minutes must be a whole number from 1 to 1440." });
    }
    const category = parseCategory(req.body.category);
    if (!category) return res.status(400).json({ message: "Invalid task category." });
    if (status !== undefined && (typeof status !== "string" || !TASK_STATUSES.includes(status))) {
      return res.status(400).json({ message: "Invalid task status." });
    }
    const start = normalizeTime(startTime);
    const end = normalizeTime(endTime);
    if (start === null || end === null) {
      return res
        .status(400)
        .json({ message: "Times must use HH:MM (24-hour) or h:mm AM/PM format." });
    }
    if (!isValidTimeRange(start, end)) {
      return res.status(400).json({ message: "End time must be after start time." });
    }
    if (
      req.body.withPeople !== undefined &&
      req.body.withPeople !== null &&
      typeof req.body.withPeople !== "string"
    ) {
      return res.status(400).json({ message: "Other people / team must be text." });
    }
    const withPeople = String(req.body.withPeople ?? "").trim();
    if (withPeople.length > LIMITS.withPeople) {
      return res.status(400).json({ message: `Other people / team must be ${LIMITS.withPeople} characters or less.` });
    }

    const projectLookup = await resolveProject(req.body.project);
    if (projectLookup.error) return res.status(400).json({ message: projectLookup.error });
    const projectId = projectLookup.project;

    // Admin department-wide tasks create an individual task entry for every active member.
    if (req.body.departmentId !== undefined) {
      if (req.user.role !== "admin") {
        return res.status(403).json({ message: "Only admins can assign tasks to a whole department." });
      }
      if (typeof req.body.departmentId !== "string" || !isValidObjectId(req.body.departmentId)) {
        return res.status(400).json({ message: "Select an active department." });
      }
      const department = await Department.findOne({ _id: req.body.departmentId.trim(), active: true });
      if (!department) return res.status(400).json({ message: "Select an active department." });
      const departmentName = department.name;
      const members = await User.find({ department: departmentName, active: true }).select("_id");
      if (!members.length) return res.status(400).json({ message: "There are no active employees in this department." });
      const docs = members.map((member) => ({
        user: member._id,
        date,
        title,
        category,
        plannedMinutes: minutes,
        startTime: start,
        endTime: end,
        withPeople,
        withUsers: [],
        project: projectId,
        ...(status !== undefined ? { status } : {})
      }));
      const created = await Task.insertMany(docs);
      await Notification.insertMany(
        members.map((member) => ({
          user: member._id,
          title: "New department task",
          message: `A task "${title}" has been assigned to your department (${departmentName}) for ${date}.`,
          type: "department-task"
        }))
      );
      logActivity("Department-wide task assigned", {
        userId: String(req.user._id),
        department: departmentName,
        taskCount: created.length,
        date
      });
      return res.status(201).json({
        tasks: created,
        departmentWide: true,
        assignedCount: created.length,
        department: departmentName
      });
    }

    let owner = req.user._id;
    if (req.user.role === "admin" && req.body.userId) {
      if (typeof req.body.userId !== "string" || !isValidObjectId(req.body.userId)) {
        return res.status(400).json({ message: "Select a valid employee." });
      }
      const u = await User.findById(req.body.userId.trim());
      if (!u) return res.status(404).json({ message: "Selected employee not found." });
      owner = u._id;
    }

    const withLookup = await resolveWithUser(req.body.withUserId, owner);
    if (withLookup.error) return res.status(400).json({ message: withLookup.error });
    const withUser = withLookup.user;

    const task = await Task.create({
      user: owner,
      date,
      title,
      category,
      plannedMinutes: minutes,
      startTime: start,
      endTime: end,
      withPeople,
      withUsers: withUser ? [withUser._id] : [],
      project: projectId,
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
    if (!isValidObjectId(req.params.id)) return res.sendStatus(404);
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
      if (typeof payload.status !== "string" || !TASK_STATUSES.includes(payload.status)) {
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

    let nextTitle;
    if (req.body.title !== undefined) {
      if (typeof req.body.title !== "string" || !req.body.title.trim()) {
        return res.status(400).json({ message: "Task detail is required." });
      }
      nextTitle = req.body.title.trim();
      if (nextTitle.length > LIMITS.title) {
        return res.status(400).json({ message: `Task detail must be ${LIMITS.title} characters or less.` });
      }
    }

    let nextCategory;
    if (req.body.category !== undefined) {
      nextCategory = parseCategory(req.body.category, null);
      if (!nextCategory) return res.status(400).json({ message: "Invalid task category." });
    }

    let nextWithPeople;
    if (req.body.withPeople !== undefined) {
      if (req.body.withPeople !== null && typeof req.body.withPeople !== "string") {
        return res.status(400).json({ message: "Other people / team must be text." });
      }
      nextWithPeople = String(req.body.withPeople ?? "").trim();
      if (nextWithPeople.length > LIMITS.withPeople) {
        return res
          .status(400)
          .json({ message: `Other people / team must be ${LIMITS.withPeople} characters or less.` });
      }
    }

    let nextStart;
    let nextEnd;
    if (req.body.startTime !== undefined) {
      nextStart = normalizeTime(req.body.startTime);
      if (nextStart === null) {
        return res.status(400).json({ message: "Times must use HH:MM (24-hour) or h:mm AM/PM format." });
      }
    }
    if (req.body.endTime !== undefined) {
      nextEnd = normalizeTime(req.body.endTime);
      if (nextEnd === null) {
        return res.status(400).json({ message: "Times must use HH:MM (24-hour) or h:mm AM/PM format." });
      }
    }
    if (nextStart !== undefined || nextEnd !== undefined) {
      const startForCheck = nextStart !== undefined ? nextStart : normalizeTime(t.startTime) || "";
      const endForCheck = nextEnd !== undefined ? nextEnd : normalizeTime(t.endTime) || "";
      if (startForCheck && endForCheck && !isValidTimeRange(startForCheck, endForCheck)) {
        return res.status(400).json({ message: "End time must be after start time." });
      }
    }

    let nextMinutes;
    if (req.body.plannedMinutes !== undefined) {
      nextMinutes = validMinutes(req.body.plannedMinutes);
      if (nextMinutes === null) {
        return res.status(400).json({ message: "Planned minutes must be a whole number from 1 to 1440." });
      }
    }

    if (req.body.status !== undefined) {
      if (typeof req.body.status !== "string" || !TASK_STATUSES.includes(req.body.status)) {
        return res.status(400).json({ message: "Invalid task status." });
      }
    }

    let nextProject;
    if (req.body.project !== undefined) {
      const projectLookup = await resolveProject(req.body.project);
      if (projectLookup.error) return res.status(400).json({ message: projectLookup.error });
      nextProject = projectLookup.project;
    }

    let nextOwner = null;
    if (req.user.role === "admin" && (req.body.userId !== undefined || req.body.user !== undefined)) {
      const ownerId = req.body.userId || req.body.user;
      if (typeof ownerId !== "string" || !isValidObjectId(ownerId)) {
        return res.status(400).json({ message: "Select a valid employee." });
      }
      const u = await User.findById(ownerId.trim());
      if (!u) return res.status(404).json({ message: "Selected employee not found." });
      nextOwner = u._id;
    }

    const finalOwnerId = String(nextOwner || t.user);
    const currentTargetId = t.withUsers?.[0] ? String(t.withUsers[0]) : "";
    let nextWithTargetId = currentTargetId;
    let nextWithTarget = null;
    let withTargetChanged = false;
    let requestToCreate = null;

    if (req.body.withUserId !== undefined) {
      if (typeof req.body.withUserId !== "string") {
        return res.status(400).json({ message: "Select another active person to work with." });
      }
      const newTargetId = req.body.withUserId.trim();
      if (newTargetId && newTargetId === finalOwnerId) {
        return res.status(400).json({ message: "Select another person to work with." });
      }
      if (newTargetId !== currentTargetId) {
        if (newTargetId) {
          const lookup = await resolveWithUser(newTargetId, finalOwnerId);
          if (lookup.error) return res.status(400).json({ message: lookup.error });
          nextWithTarget = lookup.user;
        }
        withTargetChanged = true;
        nextWithTargetId = newTargetId;
      }
    }

    // All input is valid; apply changes now.
    if (targetDate !== t.date) {
      const targetLock = await findLock(targetDate);
      if (effectiveLocked(targetDate, targetLock)) {
        return res.status(423).json({ message: "Target sheet is locked. Unlock it before moving a task." });
      }
      t.date = targetDate;
    }
    if (nextTitle !== undefined) t.title = nextTitle;
    if (nextCategory !== undefined) t.category = nextCategory;
    if (nextWithPeople !== undefined) t.withPeople = nextWithPeople;
    if (nextStart !== undefined) t.startTime = nextStart;
    if (nextEnd !== undefined) t.endTime = nextEnd;
    if (nextMinutes !== undefined) t.plannedMinutes = nextMinutes;
    if (req.body.status !== undefined) t.status = req.body.status;
    if (nextProject !== undefined) t.project = nextProject;
    if (nextOwner) t.user = nextOwner;

    if (withTargetChanged) {
      await WorkRequest.updateMany(
        {
          task: t._id,
          status: "Pending",
          ...(nextWithTarget ? { to: { $ne: nextWithTarget._id } } : {})
        },
        { $set: { status: "Cancelled", respondedAt: new Date() } }
      );
      t.withUsers = nextWithTarget ? [nextWithTarget._id] : [];

      if (nextWithTarget) {
        const existing = await WorkRequest.exists({
          task: t._id,
          to: nextWithTarget._id,
          status: "Pending"
        });
        if (!existing) requestToCreate = nextWithTarget;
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
      if (!isValidTimeRange(start, end)) {
        return res.status(400).json({ message: "End time must be after start time." });
      }
      t.startTime = start;
      t.endTime = end;
    }
    if (!t.title?.trim()) return res.status(400).json({ message: "Task title is required." });
    if (t.title.trim().length > LIMITS.title) {
      return res.status(400).json({ message: `Task detail must be ${LIMITS.title} characters or less.` });
    }
    t.title = t.title.trim();

    await t.save();

    let requestedWith = null;
    if (requestToCreate) {
      const target = await User.findOne({ _id: requestToCreate._id, active: true }).select("_id name");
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
    if (!isValidObjectId(req.params.id)) return res.sendStatus(404);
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
