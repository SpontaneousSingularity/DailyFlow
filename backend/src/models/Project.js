import mongoose from "mongoose";
const schema = new mongoose.Schema(
  {
    projectNumber: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    people: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    company: { type: String, default: "", trim: true },
    department: { type: String, default: "", trim: true },
    active: { type: Boolean, default: true }
  },
  { timestamps: true }
);
export default mongoose.model("Project", schema);
