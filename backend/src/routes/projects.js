import { Router } from "express";
import Project from "../models/Project.js";
import { auth, allow } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { logActivity } from "../middleware/audit.js";

const r = Router();
r.use(auth);

r.get(
  "/",
  asyncHandler(async (req, res) => {
    const projects = await Project.find({ active: true })
      .populate("people", "name department")
      .sort("projectNumber");
    res.json({ projects });
  })
);

r.post(
  "/",
  allow("admin"),
  asyncHandler(async (req, res) => {
    const projectNumber = String(req.body?.projectNumber || "").trim();
    const title = String(req.body?.title || "").trim();
    const people = Array.isArray(req.body?.people) ? req.body.people.filter(Boolean) : [];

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
    if (Array.isArray(req.body.people)) p.people = req.body.people.filter(Boolean);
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
