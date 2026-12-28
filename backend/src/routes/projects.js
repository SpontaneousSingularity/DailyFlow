import { Router } from "express";
import Project from "../models/Project.js";
import { auth, allow } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";

const r = Router();
r.use(auth);

r.get("/", asyncHandler(async (req, res) => {
  const projects = await Project.find({ active: true }).populate("people", "name").sort("projectNumber");
  res.json({ projects });
}));

r.post("/", allow("admin"), asyncHandler(async (req, res) => {
  const p = await Project.create({
    projectNumber: req.body.projectNumber,
    title: req.body.title,
    people: req.body.people || []
  });
  res.status(201).json({ project: p });
}));

export default r;
