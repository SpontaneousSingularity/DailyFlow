import { Router } from "express";
import TaskTemplate from "../models/TaskTemplate.js";
import User from "../models/User.js";
import Project from "../models/Project.js";
import { auth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { logActivity } from "../middleware/audit.js";
import { parseTemplateInput } from "../utils/templates.js";
import { isValidObjectId } from "../utils/validate.js";

const r = Router();
r.use(auth);

function templateQuery(userId) {
  return TaskTemplate.find({ user: userId })
    .populate("withUser", "name department")
    .populate("project", "projectNumber title")
    .sort({ updatedAt: -1, title: 1 })
    .limit(200)
    .lean();
}

r.get(
  "/",
  asyncHandler(async (req, res) => {
    const templates = await templateQuery(req.user._id);
    res.json({ templates });
  })
);

r.post(
  "/",
  asyncHandler(async (req, res) => {
    const parsed = parseTemplateInput(req.body);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const { withUserId, project, ...fields } = parsed.value;

    let withUser = null;
    if (withUserId) {
      if (!isValidObjectId(withUserId) || String(req.user._id) === withUserId) {
        return res.status(400).json({ message: "Select another active person to work with." });
      }
      const user = await User.findOne({ _id: withUserId, active: true }).select("_id");
      if (!user) return res.status(400).json({ message: "Selected person was not found or is inactive." });
      withUser = user._id;
    }

    let projectId = null;
    if (project) {
      if (!isValidObjectId(project)) {
        return res.status(400).json({ message: "Selected project was not found." });
      }
      const projectDoc = await Project.findById(project).select("_id");
      if (!projectDoc) return res.status(400).json({ message: "Selected project was not found." });
      projectId = projectDoc._id;
    }

    const fieldsToSave = { ...fields, withUser, project: projectId };
    const existing = await TaskTemplate.findOne({ user: req.user._id, titleKey: fields.titleKey });
    let template;
    if (existing) {
      existing.set(fieldsToSave);
      template = await existing.save();
    } else {
      template = await TaskTemplate.create({ user: req.user._id, ...fieldsToSave });
    }

    const saved = await TaskTemplate.findById(template._id)
      .populate("withUser", "name department")
      .populate("project", "projectNumber title")
      .lean();

    logActivity(existing ? "Task template updated" : "Task template saved", {
      userId: String(req.user._id),
      templateId: String(template._id)
    });
    res.status(existing ? 200 : 201).json({ template: saved, updated: Boolean(existing) });
  })
);

r.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) return res.sendStatus(404);
    const template = await TaskTemplate.findById(req.params.id.trim());
    if (!template) return res.sendStatus(404);
    if (String(template.user) !== String(req.user._id)) return res.sendStatus(403);

    await template.deleteOne();
    logActivity("Task template deleted", {
      userId: String(req.user._id),
      templateId: String(template._id)
    });
    res.sendStatus(204);
  })
);

export default r;
