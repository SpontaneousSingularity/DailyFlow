import mongoose from "mongoose";

const projectDirectorySchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: "Project", required: true, index: true },
    path: { type: String, default: "", trim: true, maxlength: 1024 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }
  },
  { timestamps: true }
);

projectDirectorySchema.index({ user: 1, project: 1 }, { unique: true });

export default mongoose.model("ProjectDirectory", projectDirectorySchema);
