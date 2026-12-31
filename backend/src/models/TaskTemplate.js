import mongoose from "mongoose";

const taskTemplateSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, required: true, trim: true, maxLength: 240 },
    titleKey: { type: String, required: true },
    category: { type: String, default: "Assignment" },
    plannedMinutes: { type: Number, required: true, min: 1, max: 1440 },
    startTime: { type: String, default: "" },
    endTime: { type: String, default: "" },
    withPeople: { type: String, default: "" },
    withUser: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    withUsers: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    project: { type: mongoose.Schema.Types.ObjectId, ref: "Project", default: null },
    status: {
      type: String,
      enum: ["Planned", "In Progress", "Completed", "Not Completed"],
      default: "Planned"
    }
  },
  { timestamps: true }
);

taskTemplateSchema.index({ user: 1, titleKey: 1 }, { unique: true });
taskTemplateSchema.index({ user: 1, updatedAt: -1 });

export default mongoose.model("TaskTemplate", taskTemplateSchema);
