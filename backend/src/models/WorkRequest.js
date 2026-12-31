import mongoose from "mongoose";

const workRequestSchema = new mongoose.Schema(
  {
    task: { type: mongoose.Schema.Types.ObjectId, ref: "Task", required: true, index: true },
    from: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    to: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    status: {
      type: String,
      enum: ["Pending", "Accepted", "Declined", "Cancelled", "Removed"],
      default: "Pending",
      index: true
    },
    respondedAt: { type: Date, default: null },
    acceptedTask: { type: mongoose.Schema.Types.ObjectId, ref: "Task", default: null }
  },
  { timestamps: true }
);

workRequestSchema.index({ to: 1, status: 1, createdAt: -1 });
workRequestSchema.index({ from: 1, createdAt: -1 });
workRequestSchema.index({ task: 1, to: 1, status: 1 });

export default mongoose.model("WorkRequest", workRequestSchema);
