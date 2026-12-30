import { Router } from "express";
import Department from "../models/Department.js";
import User from "../models/User.js";
import { auth, allow } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { logActivity } from "../middleware/audit.js";

const r = Router();
r.use(auth);

// Import existing department names from user records without changing existing assignments.
r.get("/", asyncHandler(async (req, res) => {
  const existing = await User.distinct("department", { department: { $nin: ["", null] } });
  for (const raw of existing) {
    const name = String(raw || "").trim();
    if (name) await Department.updateOne({ name }, { $setOnInsert: { name, active: true } }, { upsert: true });
  }
  const departments = await Department.find({ active: true }).sort({ name: 1 }).lean();
  res.json({ departments });
}));

r.use(allow("admin"));
r.post("/", asyncHandler(async (req, res) => {
  const name = String(req.body.name || "").trim();
  if (!name) return res.status(400).json({ message: "Department name is required." });
  try {
    const department = await Department.create({ name });
    logActivity("Department created", { userId: String(req.user._id), departmentId: String(department._id) });
    res.status(201).json({ department });
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ message: "This department already exists." });
    throw e;
  }
}));
r.patch("/:id", asyncHandler(async (req, res) => {
  const department = await Department.findById(req.params.id);
  if (!department) return res.sendStatus(404);
  const name = req.body.name === undefined ? department.name : String(req.body.name).trim();
  if (!name) return res.status(400).json({ message: "Department name is required." });
  const oldName = department.name;
  department.name = name;
  if (req.body.active !== undefined) department.active = !!req.body.active;
  try {
    await department.save();
    if (oldName !== name) await User.updateMany({ department: oldName }, { $set: { department: name } });
    logActivity("Department updated", { userId: String(req.user._id), departmentId: String(department._id) });
    res.json({ department });
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ message: "This department name already exists." });
    throw e;
  }
}));
export default r;
