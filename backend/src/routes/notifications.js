import { Router } from "express";
import Notification from "../models/Notification.js";
import { auth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { isValidObjectId } from "../utils/validate.js";

const r = Router();
r.use(auth);

r.get(
  "/",
  asyncHandler(async (req, res) => {
    const notifications = await Notification.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.json({ notifications, unreadCount: notifications.filter((n) => !n.readAt).length });
  })
);

r.post(
  "/:id/read",
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ message: "Notification not found." });
    }
    const item = await Notification.findOneAndUpdate(
      { _id: req.params.id.trim(), user: req.user._id, readAt: null },
      { $set: { readAt: new Date() } },
      { new: true }
    );
    if (!item) return res.status(404).json({ message: "Notification not found or already read." });
    res.json({ notification: item });
  })
);

r.post(
  "/read-all",
  asyncHandler(async (req, res) => {
    await Notification.updateMany({ user: req.user._id, readAt: null }, { $set: { readAt: new Date() } });
    res.json({ ok: true });
  })
);

export default r;
