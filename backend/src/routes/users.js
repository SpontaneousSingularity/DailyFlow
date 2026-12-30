import { Router } from "express";
import bcrypt from "bcryptjs";
import User from "../models/User.js";
import Department from "../models/Department.js";
import WorkRequest from "../models/WorkRequest.js";
import { auth, allow } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { logActivity } from "../middleware/audit.js";
import { ROLES, isValidEmail } from "../utils/validate.js";

const r = Router();
r.use(auth);

r.get(
  "/directory",
  asyncHandler(async (req, res) => {
    const users = await User.find({ active: true }).select("name department role").sort({ name: 1 }).lean();
    res.json({ users });
  })
);

r.use(allow("admin"));

function publicUser(u) {
  return {
    id: u._id,
    name: u.name,
    email: u.email,
    role: u.role,
    department: u.department,
    active: u.active
  };
}

r.get(
  "/",
  asyncHandler(async (req, res) => {
    const users = await User.find().select("-passwordHash").sort({ department: 1, name: 1 });
    res.json({ users });
  })
);

r.post(
  "/",
  asyncHandler(async (req, res) => {
    const { name, email, password, role = "employee", department = "" } = req.body || {};
    if (!name?.trim() || !email?.trim() || !password || password.length < 8) {
      return res.status(400).json({ message: "Name, email and a password of at least 8 characters are required." });
    }
    if (!isValidEmail(email)) return res.status(400).json({ message: "Enter a valid email address." });
    if (!ROLES.includes(role)) return res.status(400).json({ message: "Invalid role." });

    if (department) {
      const validDepartment = await Department.findOne({ name: String(department).trim(), active: true });
      if (!validDepartment) return res.status(400).json({ message: "Select an active department from the department list." });
    }
    try {
      const u = await User.create({
        name: name.trim(),
        email: email.toLowerCase().trim(),
        passwordHash: await bcrypt.hash(password, 12),
        role,
        department: String(department || "").trim()
      });
      logActivity("User created", { userId: String(req.user._id), targetUserId: String(u._id), role });
      res.status(201).json({ user: publicUser(u) });
    } catch (e) {
      if (e.code === 11000) return res.status(409).json({ message: "An account with this email already exists." });
      throw e;
    }
  })
);

r.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const { name, email, password, role, department, active } = req.body || {};
    const u = await User.findById(req.params.id);
    if (!u) return res.sendStatus(404);
    const wasAdmin = u.role === "admin";

    if (name !== undefined) {
      if (!String(name).trim()) return res.status(400).json({ message: "Name is required." });
      u.name = String(name).trim();
    }
    if (email !== undefined) {
      if (!isValidEmail(email)) return res.status(400).json({ message: "Enter a valid email address." });
      u.email = String(email).toLowerCase().trim();
    }
    if (role !== undefined) {
      if (!ROLES.includes(role)) return res.status(400).json({ message: "Invalid role." });
      u.role = role;
    }
    if (department !== undefined) {
      const nextDepartment = String(department).trim();
      if (nextDepartment) {
        const validDepartment = await Department.findOne({ name: nextDepartment, active: true });
        if (!validDepartment) return res.status(400).json({ message: "Select an active department from the department list." });
      }
      u.department = nextDepartment;
    }
    if (active !== undefined) u.active = !!active;
    if (password) {
      if (password.length < 8) return res.status(400).json({ message: "Password must be at least 8 characters." });
      u.passwordHash = await bcrypt.hash(password, 12);
    }

    // Admin self-protection: never allow the last active admin to be demoted or deactivated.
    const removesAdminAccess = wasAdmin && ((role !== undefined && role !== "admin") || active === false);
    if (removesAdminAccess) {
      const otherActiveAdmins = await User.countDocuments({
        role: "admin",
        active: true,
        _id: { $ne: u._id }
      });
      if (otherActiveAdmins === 0) {
        return res.status(403).json({
          message: "Cannot remove or deactivate the last active admin. Assign another active admin first."
        });
      }
    }

    try {
      await u.save();
      if (active === false) {
        await WorkRequest.updateMany(
          { to: u._id, status: "Pending" },
          { $set: { status: "Cancelled", respondedAt: new Date() } }
        );
      }
      logActivity("User updated", {
        userId: String(req.user._id),
        targetUserId: String(u._id),
        role: u.role,
        active: u.active
      });
      res.json({ user: publicUser(u) });
    } catch (e) {
      if (e.code === 11000) return res.status(409).json({ message: "Email is already in use." });
      throw e;
    }
  })
);

export default r;
