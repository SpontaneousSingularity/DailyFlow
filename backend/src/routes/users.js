import { Router } from "express";
import bcrypt from "bcryptjs";
import User from "../models/User.js";
import Company from "../models/Company.js";
import Department from "../models/Department.js";
import WorkRequest from "../models/WorkRequest.js";
import { auth, allow } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { logActivity } from "../middleware/audit.js";
import {
  ROLES,
  LIMITS,
  isValidEmail,
  isValidObjectId,
  isValidPassword
} from "../utils/validate.js";

const r = Router();
r.use(auth);

r.get(
  "/directory",
  asyncHandler(async (req, res) => {
    const users = await User.find({ active: true }).select("name department role company").sort({ name: 1 }).lean();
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
    company: u.company || "",
    active: u.active
  };
}

async function validateCompany(company) {
  if (typeof company !== "string") return { error: "Select a company." };
  const name = company.trim();
  if (!name) return { error: "Select a company." };
  const existing = await Company.findOne({ name, active: true });
  if (!existing) return { error: "Select an active company from the company list." };
  return { value: name };
}

async function validateDepartment(department) {
  const name = typeof department === "string" ? department.trim() : null;
  if (name === null) return { error: "Department must be text." };
  if (name.length > LIMITS.department) {
    return { error: `Department must be ${LIMITS.department} characters or less.` };
  }
  if (name) {
    const validDepartment = await Department.findOne({ name, active: true });
    if (!validDepartment) return { error: "Select an active department from the department list." };
  }
  return { value: name };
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
    const { name, email, password, role = "employee", department = "", company } = req.body;
    if (typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ message: "Name is required." });
    }
    if (name.trim().length > LIMITS.name) {
      return res.status(400).json({ message: `Name must be ${LIMITS.name} characters or less.` });
    }
    if (typeof email !== "string" || !isValidEmail(email)) {
      return res.status(400).json({ message: "Enter a valid email address." });
    }
    if (!isValidPassword(password)) {
      return res
        .status(400)
        .json({ message: `Password must be ${LIMITS.passwordMin} to ${LIMITS.passwordMax} characters.` });
    }
    if (typeof role !== "string" || !ROLES.includes(role)) {
      return res.status(400).json({ message: "Invalid role." });
    }
    const companyCheck = await validateCompany(company);
    if (companyCheck.error) return res.status(400).json({ message: companyCheck.error });
    const departmentCheck = await validateDepartment(department);
    if (departmentCheck.error) return res.status(400).json({ message: departmentCheck.error });

    try {
      const u = await User.create({
        name: name.trim(),
        email: email.toLowerCase().trim(),
        passwordHash: await bcrypt.hash(password, 12),
        role,
        department: departmentCheck.value,
        company: companyCheck.value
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
    if (!isValidObjectId(req.params.id)) return res.sendStatus(404);
    const { name, email, password, role, department, company, active } = req.body;
    const u = await User.findById(req.params.id.trim());
    if (!u) return res.sendStatus(404);
    const wasAdmin = u.role === "admin";

    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        return res.status(400).json({ message: "Name is required." });
      }
      if (name.trim().length > LIMITS.name) {
        return res.status(400).json({ message: `Name must be ${LIMITS.name} characters or less.` });
      }
      u.name = name.trim();
    }
    if (email !== undefined) {
      if (typeof email !== "string" || !isValidEmail(email)) {
        return res.status(400).json({ message: "Enter a valid email address." });
      }
      u.email = email.toLowerCase().trim();
    }
    if (role !== undefined) {
      if (typeof role !== "string" || !ROLES.includes(role)) {
        return res.status(400).json({ message: "Invalid role." });
      }
      u.role = role;
    }
    if (department !== undefined) {
      const departmentCheck = await validateDepartment(department);
      if (departmentCheck.error) return res.status(400).json({ message: departmentCheck.error });
      u.department = departmentCheck.value;
    }
    if (company !== undefined) {
      const companyCheck = await validateCompany(company);
      if (companyCheck.error) return res.status(400).json({ message: companyCheck.error });
      u.company = companyCheck.value;
    }
    if (active !== undefined) {
      if (typeof active !== "boolean") {
        return res.status(400).json({ message: "Active must be true or false." });
      }
      u.active = active;
    }
    if (password !== undefined && password !== "") {
      if (!isValidPassword(password)) {
        return res
          .status(400)
          .json({ message: `Password must be ${LIMITS.passwordMin} to ${LIMITS.passwordMax} characters.` });
      }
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
