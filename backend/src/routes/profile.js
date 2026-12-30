import { Router } from "express";
import bcrypt from "bcryptjs";
import User from "../models/User.js";
import Project from "../models/Project.js";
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
    const projects = await Project.find({ active: true, people: req.user._id })
      .select("projectNumber title")
      .sort("projectNumber")
      .lean();

    res.json({
      user: profileUser(req.user),
      directory: {
        path: req.user.nasPath || "",
        updatedAt: req.user.nasPathUpdatedAt || null
      },
      projects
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
  "/directory",
  asyncHandler(async (req, res) => {
    const parsed = normalizeDirectoryPath(req.body?.path);
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    const updated = await User.findByIdAndUpdate(
      req.user._id,
      {
        $set: {
          nasPath: parsed.value,
          nasPathUpdatedAt: parsed.value ? new Date() : null
        }
      },
      { new: true }
    ).select("nasPath nasPathUpdatedAt");
    if (!updated) return res.sendStatus(404);

    logActivity(parsed.value ? "NAS directory path updated" : "NAS directory path cleared", {
      userId: String(req.user._id)
    });
    res.json({
      directory: {
        path: updated.nasPath || "",
        updatedAt: updated.nasPathUpdatedAt || null
      }
    });
  })
);

export default r;
