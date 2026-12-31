import mongoose from "mongoose";
const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, unique: true },
  initial: { type: String, trim: true, uppercase: true, default: "" },
  active: { type: Boolean, default: true }
}, { timestamps: true });
export default mongoose.model("Department", schema);
