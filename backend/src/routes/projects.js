import { Router } from "express";
import Project from "../models/Project.js";
import User from "../models/User.js";
import { auth, allow } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { logActivity } from "../middleware/audit.js";
import {
  buildDirectoryRows,
  filterDirectoryRows,
  normalizeDirectoryPath
} from "../utils/directories.js";
import { LIMITS, isValidObjectId } from "../utils/validate.js";

const r = Router();
r.use(auth);

async function validatePeople(value) {
  if (value === undefined) return { value: undefined };
  if (!Array.isArray(value)) return { error: "People must be a list of employees." };
  const ids = value.map((id) => (typeof id === "string" ? id.trim() : ""));
  if (ids.some((id) => !isValidObjectId(id))) {
    return { error: "One or more selected people are invalid." };
  }
  const unique = [...new Set(ids)];
  if (value.length > 1000 || unique.length > 1000) return { error: "Too many people selected." };
  if (unique.length) {
    const found = await User.find({ _id: { $in: unique } }).select("_id").lean();
    if (found.length !== unique.length) {
      return { error: "One or more selected people were not found." };
    }
  }
  return { value: unique };
}

r.get(
  "/",
  asyncHandler(async (req, res) => {
    const projects = await Project.find({ active: true })
      .populate("people", "name department")
      .sort("projectNumber");
    res.json({ projects });
  })
);

r.get(
  "/directories",
  allow("admin"),
  asyncHandler(async (req, res) => {
    const [people, projects] = await Promise.all([
      User.find()
        .select("name email department active nasPath nasPathUpdatedAt")
        .sort("name")
        .lean(),
      Project.find({ active: true })
        .select("projectNumber title people")
        .sort("projectNumber")
        .lean()
    ]);
    const allRows = buildDirectoryRows({ users: people, projects });
    const rows = filterDirectoryRows(allRows, {
      userId: typeof req.query.userId === "string" ? req.query.userId : "",
      projectId: typeof req.query.projectId === "string" ? req.query.projectId : "",
      q: typeof req.query.q === "string" ? req.query.q.slice(0, LIMITS.search) : ""
    });
    res.json({ directories: rows, total: allRows.length });
  })
);

r.put(
  "/directories",
  allow("admin"),
  asyncHandler(async (req, res) => {
    const userId = typeof req.body?.userId === "string" ? req.body.userId.trim() : "";
    if (!isValidObjectId(userId)) {
      return res.status(400).json({ message: "Select a valid person." });
    }
    const parsed = normalizeDirectoryPath(req.body?.path);
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    const person = await User.findByIdAndUpdate(
      userId,
      {
        $set: {
          nasPath: parsed.value,
          nasPathUpdatedAt: parsed.value ? new Date() : null
        }
      },
      { new: true }
    ).select("_id name nasPath nasPathUpdatedAt");
    if (!person) return res.status(404).json({ message: "Person not found." });

    logActivity(parsed.value ? "NAS directory path updated" : "NAS directory path cleared", {
      userId: String(req.user._id),
      targetUserId: String(person._id)
    });
    res.json({
      directory: {
        user: String(person._id),
        path: person.nasPath || "",
        updatedAt: person.nasPathUpdatedAt || null
      }
    });
  })
);

r.post(
  "/",
  allow("admin"),
  asyncHandler(async (req, res) => {
    const projectNumber = typeof req.body?.projectNumber === "string" ? req.body.projectNumber.trim() : "";
    const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
    if (!projectNumber || !title) {
      return res.status(400).json({ message: "Project number and title are required." });
    }
    if (projectNumber.length > LIMITS.projectNumber) {
      return res
        .status(400)
        .json({ message: `Project number must be ${LIMITS.projectNumber} characters or less.` });
    }
    if (title.length > LIMITS.projectTitle) {
      return res
        .status(400)
        .json({ message: `Project title must be ${LIMITS.projectTitle} characters or less.` });
    }
    const peopleCheck = await validatePeople(req.body?.people);
    if (peopleCheck.error) return res.status(400).json({ message: peopleCheck.error });

    try {
      const p = await Project.create({
        projectNumber,
        title,
        people: peopleCheck.value || []
      });
      const populated = await p.populate("people", "name department");
      logActivity("Project created", {
        userId: String(req.user._id),
        projectId: String(p._id),
        projectNumber
      });
      res.status(201).json({ project: populated });
    } catch (e) {
      if (e.code === 11000) return res.status(409).json({ message: "A project with this number already exists." });
      throw e;
    }
  })
);

r.patch(
  "/:id",
  allow("admin"),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) return res.sendStatus(404);
    const p = await Project.findById(req.params.id.trim());
    if (!p) return res.sendStatus(404);

    if (req.body.title !== undefined) {
      if (typeof req.body.title !== "string" || !req.body.title.trim()) {
        return res.status(400).json({ message: "Project title is required." });
      }
      const title = req.body.title.trim();
      if (title.length > LIMITS.projectTitle) {
        return res
          .status(400)
          .json({ message: `Project title must be ${LIMITS.projectTitle} characters or less.` });
      }
      p.title = title;
    }
    if (req.body.projectNumber !== undefined) {
      if (typeof req.body.projectNumber !== "string" || !req.body.projectNumber.trim()) {
        return res.status(400).json({ message: "Project number is required." });
      }
      const projectNumber = req.body.projectNumber.trim();
      if (projectNumber.length > LIMITS.projectNumber) {
        return res
          .status(400)
          .json({ message: `Project number must be ${LIMITS.projectNumber} characters or less.` });
      }
      p.projectNumber = projectNumber;
    }
    if (req.body.people !== undefined) {
      const peopleCheck = await validatePeople(req.body.people);
      if (peopleCheck.error) return res.status(400).json({ message: peopleCheck.error });
      p.people = peopleCheck.value;
    }
    if (req.body.active !== undefined) {
      if (typeof req.body.active !== "boolean") {
        return res.status(400).json({ message: "Active must be true or false." });
      }
      p.active = req.body.active;
    }

    try {
      await p.save();
      await p.populate("people", "name department");
      logActivity("Project updated", { userId: String(req.user._id), projectId: String(p._id) });
      res.json({ project: p });
    } catch (e) {
      if (e.code === 11000) return res.status(409).json({ message: "A project with this number already exists." });
      throw e;
    }
  })
);

export default r;
