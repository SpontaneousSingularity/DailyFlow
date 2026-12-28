import {Router} from "express";import Project from "../models/Project.js";import {auth,allow} from "../middleware/auth.js";
const r=Router();r.use(auth);
r.get("/",async(_,res)=>res.json({projects:await Project.find({active:true}).populate("people","name").sort("projectNumber")}));
r.post("/",allow("admin"),async(req,res)=>{try{const p=await Project.create({projectNumber:req.body.projectNumber,title:req.body.title,people:req.body.people||[]});res.status(201).json({project:p});}catch(e){res.status(400).json({message:e.message});}});
export default r;
