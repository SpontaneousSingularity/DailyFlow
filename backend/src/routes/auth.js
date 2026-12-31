import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { auth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { loginLimiter } from "../middleware/rateLimit.js";
import { isValidEmail, LIMITS } from "../utils/validate.js";

const r = Router();

r.post(
  "/login",
  loginLimiter,
  asyncHandler(async (req, res) => {
    const rawEmail = req.body?.email;
    const rawPassword = req.body?.password;
    if (typeof rawEmail !== "string" || typeof rawPassword !== "string") {
      return res.status(400).json({ message: "Email and password are required." });
    }
    const email = rawEmail.trim().toLowerCase();
    const password = rawPassword;
    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required." });
    }
    if (password.length > LIMITS.passwordMax || !isValidEmail(email)) {
      return res.status(401).json({ message: "Incorrect email or password" });
    }

    const user = await User.findOne({ email, active: true });
    const hash = user?.passwordHash || "$2b$12$r/A.IKUTe8qE37QOySmvjOUQ58ZcdErIi9KzFctEu6ozO13kM0jhK";
    const passwordOk = await bcrypt.compare(password, hash);
    if (!user || !passwordOk) {
      return res.status(401).json({ message: "Incorrect email or password" });
    }

    const token = jwt.sign({ id: String(user._id) }, process.env.JWT_SECRET, {
      algorithm: "HS256",
      expiresIn: process.env.JWT_EXPIRES_IN || "7d"
    });
    res.json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
        company: user.company || ""
      }
    });
  })
);

r.get("/me", auth, (req, res) => {
  res.json({
    user: {
      id: req.user._id,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role,
      department: req.user.department,
      company: req.user.company || ""
    }
  });
});

export default r;
