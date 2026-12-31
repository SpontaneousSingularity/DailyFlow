import { Router } from "express";
import Task from "../models/Task.js";
import SheetLock from "../models/SheetLock.js";
import WorkRequest from "../models/WorkRequest.js";
import { auth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { logActivity } from "../middleware/audit.js";
import { effectiveLocked } from "../utils/date.js";
import {
  TASK_CATEGORIES,
  LIMITS,
  isValidObjectId,
  isValidTimeRange,
  normalizeTime,
  validMinutes
} from "../utils/validate.js";

const r = Router();
r.use(auth);

function requestQuery(filter) {
  return WorkRequest.find(filter)
    .populate("from", "name department role")
    .populate("to", "name department role")
    .populate("acceptedTask", "_id date")
    .populate({
      path: "task",
      select: "title category date plannedMinutes startTime endTime withPeople project",
      populate: { path: "project", select: "projectNumber title" }
    })
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
}

r.get(
  "/",
  asyncHandler(async (req, res) => {
    const [incoming, outgoing] = await Promise.all([
      requestQuery({ to: req.user._id, status: "Pending" }),
      requestQuery({ from: req.user._id })
    ]);

    res.json({
      incoming: incoming.filter((request) => request.task),
      outgoing
    });
  })
);

r.post(
  "/:id/accept",
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "Request not found." });
    const request = await WorkRequest.findById(req.params.id.trim());
    if (!request) return res.status(404).json({ message: "Request not found." });
    if (String(request.to) !== String(req.user._id)) {
      return res.status(403).json({ message: "Only the selected person can respond to this request." });
    }
    if (request.status !== "Pending") {
      return res.status(409).json({ message: `This request was already ${request.status.toLowerCase()}.` });
    }

    const source = await Task.findById(request.task);
    if (!source) {
      request.status = "Cancelled";
      request.respondedAt = new Date();
      await request.save();
      return res.status(404).json({ message: "The original task no longer exists." });
    }

    // Re-validate source data before copying it into the recipient's sheet.
    const title = typeof source.title === "string" ? source.title.trim() : "";
    const minutes = validMinutes(source.plannedMinutes);
    const category = TASK_CATEGORIES.includes(source.category) ? source.category : "Assignment";
    const startTime = normalizeTime(source.startTime);
    const endTime = normalizeTime(source.endTime);
    if (
      !title ||
      title.length > LIMITS.title ||
      minutes === null ||
      startTime === null ||
      endTime === null ||
      !isValidTimeRange(startTime, endTime)
    ) {
      return res.status(409).json({
        message: "This task has invalid details. Ask the sender to update it and send a new request."
      });
    }

    const lock = await SheetLock.findOne({ date: source.date });
    if (effectiveLocked(source.date, lock)) {
      return res.status(423).json({
        message: `Your sheet for ${source.date} is locked, so this task cannot be added.`
      });
    }

    const claimed = await WorkRequest.findOneAndUpdate(
      { _id: request._id, to: req.user._id, status: "Pending" },
      { $set: { status: "Accepted", respondedAt: new Date() } },
      { new: true }
    );
    if (!claimed) return res.status(409).json({ message: "This request was already handled." });

    let added;
    try {
      added = await Task.create({
        user: req.user._id,
        date: source.date,
        title,
        category,
        plannedMinutes: minutes,
        startTime,
        endTime,
        withPeople: String(source.withPeople || "").trim().slice(0, LIMITS.withPeople),
        withUsers: [
          ...new Set(
            [source.user, ...(source.withUsers || [])]
              .map((id) => String(id))
              .filter((id) => id !== String(req.user._id))
          )
        ],
        project: source.project || null,
        status: "Planned"
      });
      claimed.acceptedTask = added._id;
      await claimed.save();
    } catch (e) {
      await WorkRequest.updateOne(
        { _id: claimed._id },
        { $set: { status: "Pending" }, $unset: { respondedAt: 1, acceptedTask: 1 } }
      );
      throw e;
    }

    logActivity("Work request accepted", {
      userId: String(req.user._id),
      requestId: String(claimed._id),
      taskId: String(added._id),
      sourceTaskId: String(source._id),
      date: added.date
    });

    res.json({
      message: `Task added to your sheet${added.date ? ` for ${added.date}` : ""}.`,
      request: claimed,
      task: added
    });
  })
);

r.post(
  "/:id/decline",
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "Request not found." });
    const request = await WorkRequest.findById(req.params.id.trim());
    if (!request) return res.status(404).json({ message: "Request not found." });
    if (String(request.to) !== String(req.user._id)) {
      return res.status(403).json({ message: "Only the selected person can respond to this request." });
    }
    if (request.status !== "Pending") {
      return res.status(409).json({ message: `This request was already ${request.status.toLowerCase()}.` });
    }

    const declined = await WorkRequest.findOneAndUpdate(
      { _id: request._id, to: req.user._id, status: "Pending" },
      { $set: { status: "Declined", respondedAt: new Date() } },
      { new: true }
    );
    if (!declined) return res.status(409).json({ message: "This request was already handled." });

    logActivity("Work request declined", {
      userId: String(req.user._id),
      requestId: String(declined._id)
    });

    res.json({ message: "Request declined.", request: declined });
  })
);

export default r;
