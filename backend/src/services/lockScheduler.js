import SheetLock from "../models/SheetLock.js";
import { localDate, isLockedByTime } from "../utils/date.js";

/** Checks once every 30 seconds and creates the automatic lock for today after the cut-off. */
export function startLockScheduler() {
  setInterval(async () => {
    try {
      const date = localDate();
      if (!isLockedByTime(date)) return;
      const existing = await SheetLock.findOne({ date });
      if (!existing) {
        await SheetLock.create({
          date,
          locked: true,
          manualOverride: false,
          lockedAt: new Date(),
          reason: "Automatic 10:30 AM IST lock"
        });
      }
    } catch (e) {
      console.error("Lock scheduler:", e.message);
    }
  }, 30000);
}
