import { Router } from "express";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import User from "../models/User.js";
import Project from "../models/Project.js";
import ProjectDirectory from "../models/ProjectDirectory.js";
import { auth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { logActivity } from "../middleware/audit.js";
import { normalizeDirectoryPath } from "../utils/directories.js";

const r = Router();
r.use(auth);

function profileUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    department: user.department || ""
  };
}

r.get(
  "/",
  asyncHandler(async (req, res) => {
    const [projects, directories] = await Promise.all([
      Project.find({ active: true, people: req.user._id })
        .select("projectNumber title")
        .sort("projectNumber")
        .lean(),
      ProjectDirectory.find({ user: req.user._id }).select("project path updatedAt").lean()
    ]);

    const pathByProject = new Map(directories.map((entry) => [String(entry.project), entry]));
    res.json({
      user: profileUser(req.user),
      projects: projects.map((project) => {
        const entry = pathByProject.get(String(project._id));
        return {
          _id: project._id,
          projectNumber: project.projectNumber,
          title: project.title,
          path: entry?.path || "",
          updatedAt: entry?.updatedAt || null
        };
      })
    });
  })
);

r.patch(
  "/password",
  asyncHandler(async (req, res) => {
    const currentPassword = String(req.body?.currentPassword || "");
    const newPassword = String(req.body?.newPassword || "");
    if (!currentPassword) return res.status(400).json({ message: "Enter your current password." });
    if (newPassword.length < 8) {
      return res.status(400).json({ message: "New password must be at least 8 characters." });
    }

    const user = await User.findById(req.user._id).select("passwordHash");
    if (!user) return res.sendStatus(404);
    const matches = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!matches) return res.status(400).json({ message: "Current password is incorrect." });

    user.passwordHash = await bcrypt.hash(newPassword, 12);
    await user.save();
    logActivity("Password changed", {
      userId: String(req.user._id),
      targetUserId: String(req.user._id)
    });
    res.json({ message: "Login password updated." });
  })
);

r.put(
  "/projects/:projectId/path",
  asyncHandler(async (req, res) => {
    const { projectId } = req.params;
    if (!mongoose.isValidObjectId(projectId)) {
      return res.status(400).json({ message: "Invalid project id." });
    }
    const parsed = normalizeDirectoryPath(req.body?.path);
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    const project = await Project.findOne({
      _id: projectId,
      active: true,
      people: req.user._id
    })
      .select("projectNumber title")
      .lean();
    if (!project) {
      return res.status(400).json({ message: "You can only save NAS paths for active projects assigned to you." });
    }

    const key = { user: req.user._id, project: project._id };
    if (!parsed.value) {
      await ProjectDirectory.deleteOne(key);
      logActivity("Project directory path cleared", {
        userId: String(req.user._id),
        projectId: String(project._id),
        projectNumber: project.projectNumber
      });
      return res.json({
        project: { _id: project._id, projectNumber: project.projectNumber, title: project.title, path: "" }
      });
    }

    const entry = await ProjectDirectory.findOneAndUpdate(
      key,
      { $set: { path: parsed.value, updatedBy: req.user._id } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    logActivity("Project directory path updated", {
      userId: String(req.user._id),
      projectId: String(project._id),
      projectNumber: project.projectNumber
    });
    res.json({
      project: {
        _id: project._id,
        projectNumber: project.projectNumber,
        title: project.title,
        path: entry.path,
        updatedAt: entry.updatedAt
      }
    });
  })
);

export default r;
