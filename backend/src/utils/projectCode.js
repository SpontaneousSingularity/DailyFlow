import Project from "../models/Project.js";

export function normalizeDepartmentInitial(value) {
  if (typeof value !== "string") return "";
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
}

/** Generates a sensible default initial for legacy departments without one. */
export function deriveDepartmentInitial(name) {
  const cleaned = String(name || "").trim();
  if (!cleaned) return "";
  const words = cleaned
    .split(/\s+/)
    .map((word) => word.replace(/[^A-Za-z0-9]/g, ""))
    .filter((word) => word && !/^(and|of|the)$/i.test(word));
  if (words.length > 1) {
    return normalizeDepartmentInitial(words.map((word) => word[0]).join(""));
  }
  return normalizeDepartmentInitial(cleaned.replace(/[^A-Za-z0-9]/g, "")).slice(0, 3);
}

export function normalizeCompanyPrefix(value) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/[^A-Za-z0-9]/g, "").slice(0, 20);
}

export function deriveCompanyPrefix(name) {
  const cleaned = String(name || "").trim();
  if (!cleaned) return "";
  const words = cleaned
    .split(/\s+/)
    .map((word) => word.replace(/[^A-Za-z0-9]/g, ""))
    .filter(Boolean);
  if (words.length > 1) {
    return normalizeCompanyPrefix(words.map((word) => word[0]).join("")).toUpperCase();
  }
  return normalizeCompanyPrefix(cleaned).slice(0, 3).toUpperCase();
}

export function formatProjectNumber(prefix, initial, sequence) {
  const companyPrefix = normalizeCompanyPrefix(prefix);
  const departmentInitial = normalizeDepartmentInitial(initial);
  const number = Number(sequence);
  if (!companyPrefix || !departmentInitial || !Number.isInteger(number) || number < 1) return null;
  return `${companyPrefix}_${departmentInitial}_${String(number).padStart(3, "0")}`;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Finds the next free company-department sequence, e.g. BSSCo_HR_001, BSSCo_HR_002. */
export async function nextProjectNumber({ prefix, initial }) {
  const companyPrefix = normalizeCompanyPrefix(prefix);
  const departmentInitial = normalizeDepartmentInitial(initial);
  if (!companyPrefix || !departmentInitial) return null;

  const pattern = new RegExp(`^${escapeRegex(companyPrefix)}_${escapeRegex(departmentInitial)}_(\\d+)$`);
  const existing = await Project.find({ projectNumber: pattern }).select("projectNumber").lean();
  let max = 0;
  for (const project of existing) {
    const match = String(project.projectNumber || "").match(pattern);
    if (match) max = Math.max(max, Number(match[1]) || 0);
  }
  return formatProjectNumber(companyPrefix, departmentInitial, max + 1);
}
