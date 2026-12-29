import mongoose from "mongoose";

const taskSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    date: { type: String, required: true, index: true },
    title: { type: String, required: true, trim: true, maxLength: 240 },
    category: { type: String, default: "Assignment" },
    plannedMinutes: { type: Number, required: true, min: 1, max: 1440 },
    startTime: { type: String, default: "" },
    endTime: { type: String, default: "" },
    withPeople: { type: String, default: "" },
    withUsers: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    project: { type: mongoose.Schema.Types.ObjectId, ref: "Project", default: null },
    status: {
      type: String,
      enum: ["Planned", "In Progress", "Completed", "Not Completed"],
      default: "Planned"
    },
    importBatch: { type: String, default: null, index: true }
  },
  { timestamps: true }
);

taskSchema.index({ user: 1, date: 1 });

export default mongoose.model("Task", taskSchema);
