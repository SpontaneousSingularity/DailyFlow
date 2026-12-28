
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import User from "./src/models/User.js";

dotenv.config();

const email = process.argv[2];
const newPassword = process.argv[3];

if (!email || !newPassword || newPassword.length < 8) {
  console.log("Usage: node resetPassword.js admin@email.com NewPassword123!");
  process.exit(1);
}

try {
  await mongoose.connect(process.env.MONGODB_URI);

  const passwordHash = await bcrypt.hash(newPassword, 12);

  const user = await User.findOneAndUpdate(
    { email: email.toLowerCase() },
    { passwordHash },
    { new: true }
  );

  if (!user) {
    console.log("User not found.");
  } else {
    console.log(`Password reset successfully for ${user.email}`);
  }
} catch (error) {
  console.error(error.message);
} finally {
  await mongoose.disconnect();
}
