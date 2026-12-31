import {
  TASK_CATEGORIES,
  TASK_STATUSES,
  LIMITS,
  isPlainObject,
  isValidTimeRange,
  normalizeTime,
  validMinutes
} from "./validate.js";

/** Collapses whitespace and case so the same task title updates one template. */
export function templateTitleKey(title) {
  return String(title ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Validates and normalizes the task fields saved in a reusable task template.
 * Person/project ids are checked against the database in the route handler.
 */
export function parseTemplateInput(body) {
  if (!isPlainObject(body)) return { error: "Invalid template data." };

  if (typeof body.title !== "string") return { error: "Task detail is required before saving a template." };
  const title = body.title.trim();
  if (!title) return { error: "Task detail is required before saving a template." };
  if (title.length > LIMITS.title) {
    return { error: `Task detail must be ${LIMITS.title} characters or less.` };
  }

  if (body.category !== undefined && body.category !== null && typeof body.category !== "string") {
    return { error: "Invalid task category." };
  }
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
  if (!isValidTimeRange(startTime, endTime)) {
    return { error: "End time must be after start time." };
  }

  if (body.status !== undefined && body.status !== null && typeof body.status !== "string") {
    return { error: "Invalid task status." };
  }
  const status = String(body.status || "Planned");
  if (!TASK_STATUSES.includes(status)) return { error: "Invalid task status." };

  if (body.withPeople !== undefined && body.withPeople !== null && typeof body.withPeople !== "string") {
    return { error: "Other people / team must be text." };
  }
  const withPeople = String(body.withPeople ?? "").trim();
  if (withPeople.length > LIMITS.withPeople) {
    return { error: `Other people / team must be ${LIMITS.withPeople} characters or less.` };
  }

  if (body.withUserIds !== undefined && body.withUserIds !== null && !Array.isArray(body.withUserIds)) {
    return { error: "Select another active person to work with." };
  }
  if (body.withUserId !== undefined && body.withUserId !== null && typeof body.withUserId !== "string") {
    return { error: "Select another active person to work with." };
  }
  const rawWithUsers =
    body.withUserIds !== undefined && body.withUserIds !== null
      ? body.withUserIds
      : body.withUserId
        ? [body.withUserId]
        : [];
  if (rawWithUsers.length > 50) return { error: "Select up to 50 people to work with." };
  const withUserIds = [];
  for (const entry of rawWithUsers) {
    if (typeof entry !== "string") return { error: "Select another active person to work with." };
    const id = entry.trim().toLowerCase();
    if (!id) continue;
    if (!/^[a-f\d]{24}$/.test(id)) return { error: "Select another active person to work with." };
    if (!withUserIds.includes(id)) withUserIds.push(id);
  }
  if (withUserIds.length > 50) return { error: "Select up to 50 people to work with." };
  if (body.project !== undefined && body.project !== null && typeof body.project !== "string") {
    return { error: "Selected project was not found." };
  }

  return {
    value: {
      title,
      titleKey: templateTitleKey(title),
      category,
      plannedMinutes,
      startTime,
      endTime,
      withPeople,
      withUserIds,
      project: String(body.project ?? "").trim(),
      status
    }
  };
}
