const MAX_PATH_LENGTH = 1024;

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
  if (/[\u0000\r\n]/.test(trimmed)) {
    return { error: "NAS path must be a single line." };
  }
  return { value: trimmed };
}

export function directoryKey(userId, projectId) {
  return `${String(userId)}|${String(projectId)}`;
}

/**
 * Builds one directory row per person/project membership using the project's
 * current people list and any saved per-person NAS path.
 */
export function buildDirectoryRows({ projects = [], directories = [] } = {}) {
  const saved = new Map();
  for (const entry of directories) {
    const userId = String(entry.user?._id || entry.user || "");
    const projectId = String(entry.project?._id || entry.project || "");
    if (!userId || !projectId) continue;
    saved.set(directoryKey(userId, projectId), entry);
  }

  const rows = [];
  for (const project of projects) {
    const projectId = String(project._id);
    for (const rawPerson of project.people || []) {
      if (!rawPerson) continue;
      const person = typeof rawPerson === "object" ? rawPerson : { _id: rawPerson, name: "Unnamed employee" };
      const userId = String(person._id || "");
      if (!userId) continue;
      const entry = saved.get(directoryKey(userId, projectId));
      rows.push({
        id: entry?._id || null,
        user: {
          _id: person._id,
          name: person.name || "Unnamed employee",
          email: person.email || "",
          department: String(person.department || "").trim() || "Unassigned",
          active: person.active !== false
        },
        project: {
          _id: project._id,
          projectNumber: project.projectNumber || "",
          title: project.title || ""
        },
        path: entry?.path || "",
        updatedAt: entry?.updatedAt || null
      });
    }
  }

  return rows.sort(
    (a, b) =>
      a.user.name.localeCompare(b.user.name) ||
      a.project.projectNumber.localeCompare(b.project.projectNumber)
  );
}

/** Applies admin filters (person, project and free-text search) to directory rows. */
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
    if (projectFilter && String(row.project._id) !== projectFilter) return false;
    if (!tokens.length) return true;
    const haystack = [
      row.user.name,
      row.user.email,
      row.user.department,
      row.project.projectNumber,
      row.project.title,
      row.path
    ]
      .join(" ")
      .toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}
