import { Router } from "express";
import Project from "../models/Project.js";
import User from "../models/User.js";
import Company from "../models/Company.js";
import Department from "../models/Department.js";
import Task from "../models/Task.js";
import TaskTemplate from "../models/TaskTemplate.js";
import { auth, allow } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { logActivity } from "../middleware/audit.js";
import {
  buildDirectoryRows,
  filterDirectoryRows,
  normalizeDirectoryPath
} from "../utils/directories.js";
import { LIMITS, isValidObjectId } from "../utils/validate.js";
import { nextProjectNumber, normalizeDepartmentInitial } from "../utils/projectCode.js";

const r = Router();
r.use(auth);

async function validatePeople(value) {
  if (value === undefined) return { value: undefined };
  if (!Array.isArray(value)) return { error: "People must be a list of employees." };
  const ids = value.map((id) => (typeof id === "string" ? id.trim() : ""));
  if (ids.some((id) => !isValidObjectId(id))) {
    return { error: "One or more selected people are invalid." };
  }
  const unique = [...new Set(ids)];
  if (value.length > 1000 || unique.length > 1000) return { error: "Too many people selected." };
  if (unique.length) {
    const found = await User.find({ _id: { $in: unique } }).select("_id").lean();
    if (found.length !== unique.length) {
      return { error: "One or more selected people were not found." };
    }
  }
  return { value: unique };
}

async function resolveProjectContext(userId) {
  if (!isValidObjectId(userId)) return { error: "Select a valid project owner." };
  const owner = await User.findById(userId.trim());
  if (!owner) return { error: "Project owner was not found." };
  if (!owner.active) return { error: "Project owner account is inactive." };

  const companyName = String(owner.company || "").trim();
  if (!companyName) {
    return {
      error: `Assign a company to ${owner.name} before adding a project.`
    };
  }
  const company = await Company.findOne({ name: companyName, active: true });
  if (!company) {
    return {
      error: `Select an active company for ${owner.name} in Employee management before adding a project.`
    };
  }

  const departmentName = String(owner.department || "").trim();
  if (!departmentName) {
    return {
      error: `Assign a department to ${owner.name} before adding a project.`
    };
  }
  const department = await Department.findOne({ name: departmentName, active: true });
  if (!department) {
    return {
      error: `Select an active department for ${owner.name} before adding a project.`
    };
  }
  const initial = normalizeDepartmentInitial(department.initial);
  if (!initial) {
    return {
      error: `Add an initial for the ${department.name} department before creating projects.`
    };
  }

  return { owner, company, department, initial };
}

r.get(
  "/",
  asyncHandler(async (req, res) => {
    const projects = await Project.find({ active: true })
      .populate("people", "name department")
      .populate("owner", "name department company")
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
      q: typeof req.query.q === "string" ? req.query.q.slice(0, LIMITS.search) : ""
    });
    res.json({ directories: rows, total: allRows.length });
  })
);

r.put(
  "/directories",
  allow("admin"),
  asyncHandler(async (req, res) => {
    const userId = typeof req.body?.userId === "string" ? req.body.userId.trim() : "";
    if (!isValidObjectId(userId)) {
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
  asyncHandler(async (req, res) => {
    const isAdmin = req.user.role === "admin";
    const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
    if (!title) {
      return res.status(400).json({ message: "Project title is required." });
    }
    if (title.length > LIMITS.projectTitle) {
      return res
        .status(400)
        .json({ message: `Project title must be ${LIMITS.projectTitle} characters or less.` });
    }

    const requestedPeople = isAdmin ? req.body?.people : [String(req.user._id)];
    const peopleCheck = await validatePeople(requestedPeople);
    if (peopleCheck.error) return res.status(400).json({ message: peopleCheck.error });
    let peopleIds = peopleCheck.value || [];

    let ownerId = isAdmin
      ? typeof req.body?.ownerUserId === "string"
        ? req.body.ownerUserId.trim()
        : peopleIds[0] || ""
      : String(req.user._id);
    if (!ownerId) {
      return res.status(400).json({ message: "Select the user this project belongs to." });
    }
    const context = await resolveProjectContext(ownerId);
    if (context.error) return res.status(400).json({ message: context.error });
    if (!peopleIds.includes(String(context.owner._id))) {
      peopleIds = [String(context.owner._id), ...peopleIds];
    }

    let created = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const projectNumber = await nextProjectNumber({
        prefix: context.company.prefix,
        initial: context.initial
      });
      try {
        created = await Project.create({
          projectNumber,
          title,
          people: peopleIds,
          owner: context.owner._id,
          company: context.company.name,
          department: context.department.name
        });
        break;
      } catch (e) {
        if (e.code === 11000 && attempt < 3) continue;
        if (e.code === 11000) {
          return res.status(409).json({ message: "Could not allocate a unique project number. Try again." });
        }
        throw e;
      }
    }

    await created.populate("people", "name department");
    await created.populate("owner", "name department company");
    logActivity("Project created", {
      userId: String(req.user._id),
      projectId: String(created._id),
      projectNumber: created.projectNumber
    });
    res.status(201).json({ project: created });
  })
);

r.patch(
  "/:id",
  allow("admin"),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) return res.sendStatus(404);
    const p = await Project.findById(req.params.id.trim());
    if (!p) return res.sendStatus(404);

    if (req.body.title !== undefined) {
      if (typeof req.body.title !== "string" || !req.body.title.trim()) {
        return res.status(400).json({ message: "Project title is required." });
      }
      const title = req.body.title.trim();
      if (title.length > LIMITS.projectTitle) {
        return res
          .status(400)
          .json({ message: `Project title must be ${LIMITS.projectTitle} characters or less.` });
      }
      p.title = title;
    }
    if (req.body.people !== undefined) {
      const peopleCheck = await validatePeople(req.body.people);
      if (peopleCheck.error) return res.status(400).json({ message: peopleCheck.error });
      p.people = peopleCheck.value;
    }
    if (req.body.ownerUserId !== undefined) {
      const ownerId = typeof req.body.ownerUserId === "string" ? req.body.ownerUserId.trim() : "";
      if (!ownerId) return res.status(400).json({ message: "Select the user this project belongs to." });
      const currentOwnerId = String(p.owner || p.people?.[0] || "");
      if (ownerId !== currentOwnerId) {
        const context = await resolveProjectContext(ownerId);
        if (context.error) return res.status(400).json({ message: context.error });

        p.owner = context.owner._id;
        p.company = context.company.name;
        p.department = context.department.name;
        if (!p.people.some((id) => String(id) === String(context.owner._id))) {
          p.people.push(context.owner._id);
        }
        p.projectNumber = await nextProjectNumber({
          prefix: context.company.prefix,
          initial: context.initial
        });
      }
    }
    if (req.body.active !== undefined) {
      if (typeof req.body.active !== "boolean") {
        return res.status(400).json({ message: "Active must be true or false." });
      }
      p.active = req.body.active;
    }

    try {
      await p.save();
      await p.populate("people", "name department");
      await p.populate("owner", "name department company");
      logActivity("Project updated", { userId: String(req.user._id), projectId: String(p._id) });
      res.json({ project: p });
    } catch (e) {
      if (e.code === 11000) return res.status(409).json({ message: "A project with this number already exists." });
      throw e;
    }
  })
);

r.delete(
  "/:id",
  allow("admin"),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) return res.sendStatus(404);
    const project = await Project.findByIdAndDelete(req.params.id.trim());
    if (!project) return res.sendStatus(404);

    await Promise.all([
      Task.updateMany({ project: project._id }, { $set: { project: null } }),
      TaskTemplate.updateMany({ project: project._id }, { $set: { project: null } })
    ]);

    logActivity("Project deleted", {
      userId: String(req.user._id),
      projectId: String(project._id),
      projectNumber: project.projectNumber
    });
    res.json({ message: "Project deleted." });
  })
);

export default r;
