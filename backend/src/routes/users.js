import { Router } from "express";
import bcrypt from "bcryptjs";
import User from "../models/User.js";
import { auth, allow } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";

const r = Router();
r.use(auth, allow("admin"));

const ROLES = ["employee", "manager", "admin", "ceo"];

r.get("/", asyncHandler(async (req, res) => {
  const users = await User.find().select("-passwordHash").sort({ department: 1, name: 1 });
  res.json({ users });
}));

r.post("/", asyncHandler(async (req, res) => {
  const { name, email, password, role = "employee", department = "" } = req.body;
  if (!name?.trim() || !email?.trim() || !password || password.length < 8) {
    return res.status(400).json({ message: "Name, email and a password of at least 8 characters are required." });
  }
  if (!ROLES.includes(role)) return res.status(400).json({ message: "Invalid role." });
  try {
    const u = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      passwordHash: await bcrypt.hash(password, 12),
      role,
      department: department.trim()
    });
    res.status(201).json({ user: { id: u._id, name: u.name, email: u.email, role: u.role, department: u.department, active: u.active } });
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ message: "An account with this email already exists." });
    throw e;
  }
}));

r.patch("/:id", asyncHandler(async (req, res) => {
  const u = await User.findById(req.params.id);
  if (!u) return res.sendStatus(404);
  if (!req.user || req.user.role !== "admin") return res.sendStatus(403);

  const changes = {};
  if (name !== undefined) changes.name = name.trim();
  if (email !== undefined) changes.email = email.toLowerCase().trim();
  if (role !== undefined) {
    if (!ROLES.includes(role)) return res.status(400).json({ message: "Invalid role." });
    changes.role = role;
  }
  if (department !== undefined) changes.department = department.trim();
  if (active !== undefined) changes.active = !!active;
  if (password) {
    if (password.length < 8) return res.status(400).json({ message: "Password must be at least 8 characters." });
    changes.passwordHash = await bcrypt.hash(password, 12);
  }

  // Admin self-protection: prevent the sole admin from removing their own admin status
  if (changes.role && changes.role !== "admin" && u.role === "admin" && u._id.toString() === req.user.id) {
    // Check if there are any other admin users besides this one
    const otherAdmins = await User.countDocuments({ role: "admin", _id: { $ne: u._id } });
    if (otherAdmins === 0) {
      return res.status(403).json({ message: "Cannot remove the last admin's admin role. Assign another user as admin first." });
    }
  }

  if (changes.role && changes.role !== "admin" && u.role === "admin" && u._id.toString() === req.user.id && active === false) {
    const otherAdmins = await User.countDocuments({ role: "admin", _id: { $ne: u._id }, active: true });
    if (otherAdmins === 0) {
      return res.status(403).json({ message: "Cannot deactivate the last active admin account. Assign another user as admin first." });
    }
  }

  try {
    await u.save();
    res.json({ user: { id: u._id, name: u.name, email: u.email, role: u.role, department: u.department, active: u.active } });
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ message: "Email is already in use." });
    throw e;
  }
}));

export default r;