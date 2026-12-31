import { LIMITS } from "./validate.js";

const MAX_PATH_LENGTH = LIMITS.directoryPath;

/**
 * Validates and trims a NAS directory path.
 * Empty input means "clear the path"; paths are stored exactly as entered otherwise.
 */
export function normalizeDirectoryPath(value) {
  if (value === undefined || value === null) return { value: "" };
  if (typeof value !== "string") return { error: "NAS path must be a valid string." };
  const trimmed = value.trim();
  if (!trimmed) return { value: "" };
  if (trimmed.length > MAX_PATH_LENGTH) {
    return { error: `NAS path cannot exceed ${MAX_PATH_LENGTH} characters.` };
  }
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return { error: "NAS path must be a single line without control characters." };
  }
  return { value: trimmed };
}

/**
 * Builds one directory row per person. Each person has a single NAS folder
 * shared across every project they are assigned to.
 */
export function buildDirectoryRows({ users = [], projects = [] } = {}) {
  const projectsByUser = new Map();
  for (const project of projects) {
    const projectInfo = {
      _id: project._id,
      projectNumber: project.projectNumber || "",
      title: project.title || ""
    };
    for (const rawPerson of project.people || []) {
      if (!rawPerson) continue;
      const userId = String(rawPerson._id || rawPerson);
      if (!userId) continue;
      if (!projectsByUser.has(userId)) projectsByUser.set(userId, []);
      projectsByUser.get(userId).push(projectInfo);
    }
  }

  return users
    .map((person) => ({
      user: {
        _id: person._id,
        name: person.name || "Unnamed employee",
        email: person.email || "",
        department: String(person.department || "").trim() || "Unassigned",
        active: person.active !== false
      },
      path: person.nasPath || "",
      updatedAt: person.nasPathUpdatedAt || null,
      projects: (projectsByUser.get(String(person._id)) || []).sort((a, b) =>
        a.projectNumber.localeCompare(b.projectNumber)
      )
    }))
    .sort((a, b) => a.user.name.localeCompare(b.user.name));
}

/**
 * Applies admin filters (person, assigned project and free-text search)
 * to the per-person directory rows.
 */
export function filterDirectoryRows(rows = [], { userId = "", projectId = "", q = "" } = {}) {
  const userFilter = String(userId || "").trim();
  const projectFilter = String(projectId || "").trim();
  const tokens = String(q || "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  return rows.filter((row) => {
    if (userFilter && String(row.user._id) !== userFilter) return false;
    if (projectFilter && !(row.projects || []).some((project) => String(project._id) === projectFilter)) {
      return false;
    }
    if (!tokens.length) return true;
    const haystack = [
      row.user.name,
      row.user.email,
      row.user.department,
      row.path,
      ...(row.projects || []).flatMap((project) => [project.projectNumber, project.title])
    ]
      .join(" ")
      .toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}
