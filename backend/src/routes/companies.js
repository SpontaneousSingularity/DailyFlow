import { Router } from "express";
import Company from "../models/Company.js";
import User from "../models/User.js";
import Project from "../models/Project.js";
import { auth, allow } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { logActivity } from "../middleware/audit.js";
import { LIMITS, isValidObjectId } from "../utils/validate.js";
import { deriveCompanyPrefix, normalizeCompanyPrefix } from "../utils/projectCode.js";

const r = Router();
r.use(auth);

function validateName(value) {
  if (typeof value !== "string" || !value.trim()) return { error: "Company name is required." };
  const name = value.trim();
  if (name.length > LIMITS.company) {
    return { error: `Company name must be ${LIMITS.company} characters or less.` };
  }
  return { value: name };
}

function validatePrefix(value) {
  if (typeof value !== "string") return { error: "Company prefix is required." };
  const raw = value.trim();
  if (!raw) return { error: "Company prefix is required." };
  if (!/^[A-Za-z0-9]{1,20}$/.test(raw)) {
    return { error: "Company prefix must be 1 to 20 letters or numbers." };
  }
  return { value: normalizeCompanyPrefix(raw) };
}

async function ensureLegacyCompanies() {
  const names = await User.distinct("company", { company: { $nin: ["", null] } });
  for (const raw of names) {
    const name = String(raw || "").trim();
    if (!name) continue;
    const exists = await Company.findOne({ name });
    if (exists) continue;
    await Company.create({ name, prefix: deriveCompanyPrefix(name) || "CO" });
  }
}

r.get(
  "/",
  asyncHandler(async (req, res) => {
    await ensureLegacyCompanies();
    const companies = await Company.find({ active: true }).sort({ name: 1 }).lean();
    res.json({ companies });
  })
);

r.use(allow("admin"));

r.post(
  "/",
  asyncHandler(async (req, res) => {
    const nameCheck = validateName(req.body?.name);
    if (nameCheck.error) return res.status(400).json({ message: nameCheck.error });
    const prefixCheck = validatePrefix(req.body?.prefix);
    if (prefixCheck.error) return res.status(400).json({ message: prefixCheck.error });

    const duplicate = await Company.findOne({
      $or: [
        { name: new RegExp(`^${nameCheck.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
        { prefix: new RegExp(`^${prefixCheck.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") }
      ]
    }).lean();
    if (duplicate) {
      return res.status(409).json({ message: "A company with this name or prefix already exists." });
    }

    try {
      const company = await Company.create({ name: nameCheck.value, prefix: prefixCheck.value });
      logActivity("Company created", { userId: String(req.user._id), companyId: String(company._id) });
      res.status(201).json({ company });
    } catch (e) {
      if (e.code === 11000) {
        return res.status(409).json({ message: "A company with this name or prefix already exists." });
      }
      throw e;
    }
  })
);

r.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) return res.sendStatus(404);
    const company = await Company.findById(req.params.id.trim());
    if (!company) return res.sendStatus(404);

    const oldName = company.name;
    let name = company.name;
    let prefix = company.prefix;
    if (req.body.name !== undefined) {
      const nameCheck = validateName(req.body.name);
      if (nameCheck.error) return res.status(400).json({ message: nameCheck.error });
      name = nameCheck.value;
    }
    if (req.body.prefix !== undefined) {
      const prefixCheck = validatePrefix(req.body.prefix);
      if (prefixCheck.error) return res.status(400).json({ message: prefixCheck.error });
      prefix = prefixCheck.value;
    }
    if (req.body.active !== undefined) {
      if (typeof req.body.active !== "boolean") {
        return res.status(400).json({ message: "Active must be true or false." });
      }
      company.active = req.body.active;
    }

    const duplicate = await Company.findOne({
      _id: { $ne: company._id },
      $or: [
        { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
        { prefix: new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") }
      ]
    }).lean();
    if (duplicate) {
      return res.status(409).json({ message: "A company with this name or prefix already exists." });
    }

    company.name = name;
    company.prefix = prefix;
    try {
      await company.save();
      if (oldName !== name) {
        await User.updateMany({ company: oldName }, { $set: { company: name } });
        await Project.updateMany({ company: oldName }, { $set: { company: name } });
      }
      logActivity("Company updated", { userId: String(req.user._id), companyId: String(company._id) });
      res.json({ company });
    } catch (e) {
      if (e.code === 11000) {
        return res.status(409).json({ message: "A company with this name or prefix already exists." });
      }
      throw e;
    }
  })
);

export default r;
