import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import dotenv from "dotenv";
import authRoutes from "./src/routes/auth.js";
import taskRoutes from "./src/routes/tasks.js";
import projectRoutes from "./src/routes/projects.js";
import userRoutes from "./src/routes/users.js";
import reportRoutes from "./src/routes/reports.js";
import { startLockScheduler } from "./src/services/lockScheduler.js";
dotenv.config();
const app=express();
app.use(cors({origin:process.env.CLIENT_ORIGIN?.split(",") || true}));
app.use(express.json({limit:"1mb"}));
app.get("/api/health",(_,res)=>res.json({ok:true,service:"DailyFlow API"}));
app.use("/api/auth",authRoutes);
app.use("/api/tasks",taskRoutes);
app.use("/api/projects",projectRoutes);
app.use("/api/users",userRoutes);
app.use("/api/reports",reportRoutes);
const port=process.env.PORT||5000;
mongoose.connect(process.env.MONGODB_URI||"mongodb://127.0.0.1:27017/dailyflow")
 .then(()=>{console.log("MongoDB connected");startLockScheduler();app.listen(port,"0.0.0.0",()=>console.log(`DailyFlow API listening on ${port}`));})
 .catch(err=>{console.error("MongoDB connection failed:",err.message);process.exit(1);});
