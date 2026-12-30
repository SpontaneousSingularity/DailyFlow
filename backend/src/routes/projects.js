import { Router } from "express";
import mongoose from "mongoose";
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

const r = Router();
r.use(auth);

function cleanPersonIds(value) {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .map((id) => String(id || "").trim())
        .filter((id) => mongoose.isValidObjectId(id))
    )
  ];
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
      q: typeof req.query.q === "string" ? req.query.q : ""
    });
    res.json({ directories: rows, total: allRows.length });
  })
);

r.put(
  "/directories",
  allow("admin"),
  asyncHandler(async (req, res) => {
    const userId = String(req.body?.userId || "").trim();
    if (!mongoose.isValidObjectId(userId)) {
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
    const projectNumber = String(req.body?.projectNumber || "").trim();
    const title = String(req.body?.title || "").trim();
    const people = cleanPersonIds(req.body?.people);

    if (!projectNumber || !title) {
      return res.status(400).json({ message: "Project number and title are required." });
    }

    try {
      const p = await Project.create({ projectNumber, title, people });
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
    const p = await Project.findById(req.params.id);
    if (!p) return res.sendStatus(404);

    if (req.body.title !== undefined) {
      const title = String(req.body.title).trim();
      if (!title) return res.status(400).json({ message: "Project title is required." });
      p.title = title;
    }
    if (req.body.projectNumber !== undefined) {
      const projectNumber = String(req.body.projectNumber).trim();
      if (!projectNumber) return res.status(400).json({ message: "Project number is required." });
      p.projectNumber = projectNumber;
    }
    if (Array.isArray(req.body.people)) {
      p.people = cleanPersonIds(req.body.people);
    }
    if (req.body.active !== undefined) p.active = !!req.body.active;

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
