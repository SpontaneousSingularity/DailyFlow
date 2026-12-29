/**
 * Reset a user's password without putting the new password in shell history.
 * Usage: node resetPassword.js user@example.com
 * Then type the new password when prompted.
 */
import readline from "readline";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import User from "./src/models/User.js";

dotenv.config();

const email = process.argv[2];
if (!email) {
  console.log("Usage: node resetPassword.js user@example.com");
  process.exit(1);
}

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = () => {}; // suppress echoed characters
    process.stdout.write(question);
    rl.question("", (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

try {
  const newPassword = await askHidden("New password (min 8 characters): ");
  if (!newPassword || newPassword.length < 8) {
    console.log("Password must be at least 8 characters.");
    process.exitCode = 1;
  } else {
    await mongoose.connect(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/dailyflow");
    const passwordHash = await bcrypt.hash(newPassword, 12);
    const user = await User.findOneAndUpdate({ email: email.toLowerCase().trim() }, { passwordHash }, { new: true });
    console.log(user ? `Password reset successfully for ${user.email}` : "User not found.");
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect().catch(() => {});
}
