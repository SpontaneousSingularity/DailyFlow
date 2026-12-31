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

export const COMPANIES = ["Dynovo Global Solutions", "BSSco"];

export const LIMITS = {
  title: 240,
  withPeople: 240,
  category: 60,
  name: 120,
  email: 254,
  department: 80,
  company: 80,
  projectNumber: 60,
  projectTitle: 160,
  passwordMin: 8,
  passwordMax: 128,
  directoryPath: 1024,
  search: 100
};

export function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** True for a 24-character MongoDB ObjectId string. */
export function isValidObjectId(value) {
  return typeof value === "string" && /^[a-f\d]{24}$/i.test(value.trim());
}

/** Returns true when value is a real calendar date in YYYY-MM-DD format. */
export function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString().slice(0, 10) === value;
}

/** Returns a whole number of minutes between 1 and 1440, or null when invalid. */
export function validMinutes(value) {
  if (typeof value === "number") {
    return Number.isInteger(value) && value >= 1 && value <= 1440 ? value : null;
  }
  if (typeof value !== "string") return null;
  const s = value.trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isInteger(n) && n >= 1 && n <= 1440 ? n : null;
}

export function isValidEmail(value) {
  return (
    typeof value === "string" &&
    value.trim().length <= LIMITS.email &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
  );
}

export function isValidPassword(value) {
  return (
    typeof value === "string" &&
    value.length >= LIMITS.passwordMin &&
    value.length <= LIMITS.passwordMax
  );
}

/** True when an optional time value is blank or a valid 12/24-hour time. */
export function isValidOptionalTime(value) {
  const normalized = normalizeTime(value);
  return normalized !== null;
}

/** True when an optional time range is empty or the end is after the start. */
export function isValidTimeRange(start, end) {
  if (!start || !end) return true;
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  return eh * 60 + em > sh * 60 + sm;
}

/**
 * Normalises an optional time to 24-hour HH:MM.
 * Accepts "09:10", "9:10 am", "09:10 PM" and empty values.
 * Returns "" for empty input and null for invalid input.
 */
export function normalizeTime(value) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string" && typeof value !== "number") return null;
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
