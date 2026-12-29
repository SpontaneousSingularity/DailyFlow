const timeZone = () => process.env.TIME_ZONE || "Asia/Kolkata";

/** Today's date in the configured office time zone as YYYY-MM-DD. */
export function localDate() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timeZone() }).format(new Date());
}

/**
 * Time-based lock rule:
 * - Past dates are locked (history is read-only unless an admin overrides).
 * - Future dates are open for planning ahead.
 * - Today is open until the daily cut-off (default 10:30), then locked.
 */
export function isLockedByTime(date) {
  const today = localDate();
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  if (date < today) return true;
  if (date > today) return false;

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timeZone(),
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  })
    .format(new Date())
    .split(":")
    .map(Number);

  const lockHour = Number(process.env.LOCK_HOUR ?? 10);
  const lockMinute = Number(process.env.LOCK_MINUTE ?? 30);
  return parts[0] > lockHour || (parts[0] === lockHour && parts[1] >= lockMinute);
}

/** A manual admin override always wins over the time-based rule. */
export function effectiveLocked(date, lock) {
  if (lock?.manualOverride) return !!lock.locked;
  return isLockedByTime(date);
}
