import { Router } from "express";
import Department from "../models/Department.js";
import User from "../models/User.js";
import Project from "../models/Project.js";
import { auth, allow } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { logActivity } from "../middleware/audit.js";
import { LIMITS, isValidObjectId } from "../utils/validate.js";
import { deriveDepartmentInitial, normalizeDepartmentInitial } from "../utils/projectCode.js";

const r = Router();
r.use(auth);

function validateInitial(value) {
  if (typeof value !== "string") return { error: "Department initial is required." };
  const raw = value.trim();
  if (!raw) return { error: "Department initial is required." };
  if (!/^[A-Za-z0-9]{1,12}$/.test(raw)) {
    return { error: "Department initial must be 1 to 12 letters or numbers." };
  }
  return { value: normalizeDepartmentInitial(raw) };
}

// Import existing department names from user records without changing existing assignments.
r.get(
  "/",
  asyncHandler(async (req, res) => {
    const existing = await User.distinct("department", { department: { $nin: ["", null] } });
    for (const raw of existing) {
      const name = String(raw || "").trim();
      if (!name) continue;
      await Department.updateOne(
        { name },
        { $setOnInsert: { name, initial: deriveDepartmentInitial(name), active: true } },
        { upsert: true }
      );
    }
    const missingInitial = await Department.find({
      active: true,
      $or: [{ initial: { $exists: false } }, { initial: "" }, { initial: null }]
    });
    for (const department of missingInitial) {
      department.initial = deriveDepartmentInitial(department.name);
      await department.save();
    }
    const departments = await Department.find({ active: true }).sort({ name: 1 }).lean();
    res.json({ departments });
  })
);

r.use(allow("admin"));
r.post(
  "/",
  asyncHandler(async (req, res) => {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (!name) return res.status(400).json({ message: "Department name is required." });
    if (name.length > LIMITS.department) {
      return res
        .status(400)
        .json({ message: `Department name must be ${LIMITS.department} characters or less.` });
    }
    const initialCheck = validateInitial(req.body?.initial);
    if (initialCheck.error) return res.status(400).json({ message: initialCheck.error });
    try {
      const department = await Department.create({ name, initial: initialCheck.value });
      logActivity("Department created", {
        userId: String(req.user._id),
        departmentId: String(department._id)
      });
      res.status(201).json({ department });
    } catch (e) {
      if (e.code === 11000) return res.status(409).json({ message: "This department already exists." });
      throw e;
    }
  })
);
r.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) return res.sendStatus(404);
    const department = await Department.findById(req.params.id.trim());
    if (!department) return res.sendStatus(404);
    let name = department.name;
    let initial = department.initial || deriveDepartmentInitial(department.name);
    if (req.body.name !== undefined) {
      if (typeof req.body.name !== "string" || !req.body.name.trim()) {
        return res.status(400).json({ message: "Department name is required." });
      }
      name = req.body.name.trim();
      if (name.length > LIMITS.department) {
        return res
          .status(400)
          .json({ message: `Department name must be ${LIMITS.department} characters or less.` });
      }
    }
    if (req.body.initial !== undefined) {
      const initialCheck = validateInitial(req.body.initial);
      if (initialCheck.error) return res.status(400).json({ message: initialCheck.error });
      initial = initialCheck.value;
    }
    if (req.body.active !== undefined) {
      if (typeof req.body.active !== "boolean") {
        return res.status(400).json({ message: "Active must be true or false." });
      }
      if (req.body.active === false) {
        const assigned = await User.countDocuments({ department: department.name, active: true });
        if (assigned > 0) {
          return res.status(409).json({
            message: "Reassign the employees in this department before making it inactive."
          });
        }
      }
      department.active = req.body.active;
    }
    const oldName = department.name;
    department.name = name;
    department.initial = initial;
    try {
      await department.save();
      if (oldName !== name) {
        await User.updateMany({ department: oldName }, { $set: { department: name } });
        await Project.updateMany({ department: oldName }, { $set: { department: name } });
      }
      logActivity("Department updated", {
        userId: String(req.user._id),
        departmentId: String(department._id)
      });
      res.json({ department });
    } catch (e) {
      if (e.code === 11000) return res.status(409).json({ message: "This department name already exists." });
      throw e;
    }
  })
);
export default r;
