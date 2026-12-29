export const TASK_STATUSES = ["Planned", "In Progress", "Completed", "Not Completed"];

export const TASK_CATEGORIES = [
  "Assignment",
  "Routine",
  "External Meeting",
  "Internal Meeting",
  "Learning",
  "Other"
];

export const ROLES = ["employee", "manager", "admin", "ceo"];

/** Returns true when value is a real calendar date in YYYY-MM-DD format. */
export function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString().slice(0, 10) === value;
}

/** Returns a whole number of minutes between 1 and 1440, or null when invalid. */
export function validMinutes(value) {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 1440 ? n : null;
}

export function isValidEmail(value) {
  return typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/**
 * Normalises an optional time to 24-hour HH:MM.
 * Accepts "09:10", "9:10 am", "09:10 PM" and empty values.
 * Returns "" for empty input and null for invalid input.
 */
export function normalizeTime(value) {
  if (value === undefined || value === null) return "";
  const s = String(value).trim();
  if (!s) return "";

  const twelve = s.match(/^(\d{1,2}):(\d{2})\s*([ap])\.?m\.?$/i);
  if (twelve) {
    let hour = Number(twelve[1]);
    const minute = Number(twelve[2]);
    if (hour < 1 || hour > 12 || minute > 59) return null;
    if (hour === 12) hour = 0;
    if (twelve[3].toLowerCase() === "p") hour += 12;
    return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  }

  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : null;
}

/** Basic time format check for optional fields (empty is allowed). */
export function isValidOptionalTime(value) {
  return normalizeTime(value) !== null;
}
