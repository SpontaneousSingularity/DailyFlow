import mongoose from "mongoose";import bcrypt from "bcryptjs";import dotenv from "dotenv";import User from "../src/models/User.js";dotenv.config();
await mongoose.connect(process.env.MONGODB_URI||"mongodb://127.0.0.1:27017/dailyflow");
const email=(process.env.ADMIN_EMAIL||"admin@dailyflow.local").toLowerCase();const password=process.env.ADMIN_PASSWORD||"ChangeThisPassword123!";
const hash=await bcrypt.hash(password,12);await User.updateOne({email},{$setOnInsert:{name:process.env.ADMIN_NAME||"DailyFlow Admin",email,passwordHash:hash,role:"admin",company:"Dynovo Global Solutions"}},{upsert:true});
console.log(`Admin ready: ${email}. Change the initial password before office use.`);await mongoose.disconnect();
