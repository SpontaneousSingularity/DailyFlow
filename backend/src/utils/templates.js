import { TASK_CATEGORIES, TASK_STATUSES, normalizeTime, validMinutes } from "./validate.js";

/** Collapses whitespace and case so the same task title updates one template. */
export function templateTitleKey(title) {
  return String(title ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function timeToMinutes(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

/**
 * Validates and normalizes the task fields saved in a reusable task template.
 * Person/project ids are checked against the database in the route handler.
 */
export function parseTemplateInput(body = {}) {
  const title = String(body.title ?? "").trim();
  if (!title) return { error: "Task detail is required before saving a template." };
  if (title.length > 240) return { error: "Task detail must be 240 characters or less." };

  const category = String(body.category || "Assignment").trim();
  if (!TASK_CATEGORIES.includes(category)) return { error: "Invalid task category." };

  const plannedMinutes = validMinutes(body.plannedMinutes);
  if (plannedMinutes === null) {
    return { error: "Planned minutes must be a whole number from 1 to 1440." };
  }

  const startTime = normalizeTime(body.startTime);
  const endTime = normalizeTime(body.endTime);
  if (startTime === null || endTime === null) {
    return { error: "Times must use HH:MM (24-hour) or h:mm AM/PM format." };
  }
  if (startTime && endTime && timeToMinutes(endTime) <= timeToMinutes(startTime)) {
    return { error: "End time must be after start time." };
  }

  const status = String(body.status || "Planned");
  if (!TASK_STATUSES.includes(status)) return { error: "Invalid task status." };

  return {
    value: {
      title,
      titleKey: templateTitleKey(title),
      category,
      plannedMinutes,
      startTime,
      endTime,
      withPeople: String(body.withPeople ?? "").trim(),
      withUserId: String(body.withUserId ?? "").trim(),
      project: String(body.project ?? "").trim(),
      status
    }
  };
}
