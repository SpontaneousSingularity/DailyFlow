import test from "node:test";
import assert from "node:assert/strict";
import { parseTemplateInput, templateTitleKey } from "../src/utils/templates.js";

test("templateTitleKey normalizes whitespace and case", () => {
  assert.equal(templateTitleKey("  Daily   Standup  "), "daily standup");
  assert.equal(templateTitleKey("DAILY standup"), "daily standup");
  assert.equal(templateTitleKey(null), "");
});

test("parseTemplateInput normalizes a complete task template", () => {
  const parsed = parseTemplateInput({
    title: "  Daily standup  ",
    category: "Routine",
    plannedMinutes: "45",
    startTime: "9:15 am",
    endTime: "10:00",
    withPeople: "  Design team  ",
    withUserId: " 507f1f77bcf86cd799439011 ",
    project: " 507f1f77bcf86cd799439012 ",
    status: "In Progress"
  });

  assert.equal(parsed.error, undefined);
  assert.deepEqual(parsed.value, {
    title: "Daily standup",
    titleKey: "daily standup",
    category: "Routine",
    plannedMinutes: 45,
    startTime: "09:15",
    endTime: "10:00",
    withPeople: "Design team",
    withUserIds: ["507f1f77bcf86cd799439011"],
    project: "507f1f77bcf86cd799439012",
    status: "In Progress"
  });
});

test("parseTemplateInput accepts multiple working-with people", () => {
  const parsed = parseTemplateInput({
    title: "Review",
    plannedMinutes: 30,
    withUserIds: [
      " 507f1f77bcf86cd799439011 ",
      "507f1f77bcf86cd799439012",
      "507f1f77bcf86cd799439011"
    ]
  });
  assert.equal(parsed.error, undefined);
  assert.deepEqual(parsed.value.withUserIds, [
    "507f1f77bcf86cd799439011",
    "507f1f77bcf86cd799439012"
  ]);
});

test("parseTemplateInput allows optional fields to be blank and applies defaults", () => {
  const parsed = parseTemplateInput({ title: "Write report", plannedMinutes: 30 });
  assert.deepEqual(parsed.value, {
    title: "Write report",
    titleKey: "write report",
    category: "Assignment",
    plannedMinutes: 30,
    startTime: "",
    endTime: "",
    withPeople: "",
    withUserIds: [],
    project: "",
    status: "Planned"
  });
});

test("parseTemplateInput rejects invalid template fields", () => {
  assert.match(parseTemplateInput({ title: " ", plannedMinutes: 30 }).error, /Task detail is required/);
  assert.match(parseTemplateInput({ title: "x".repeat(241), plannedMinutes: 30 }).error, /240/);
  assert.match(parseTemplateInput({ title: "Task", category: "Unknown", plannedMinutes: 30 }).error, /category/);
  assert.match(parseTemplateInput({ title: "Task", plannedMinutes: 0 }).error, /Planned minutes/);
  assert.match(parseTemplateInput({ title: "Task", plannedMinutes: 30, startTime: "25:00" }).error, /Times/);
  assert.match(
    parseTemplateInput({ title: "Task", plannedMinutes: 30, startTime: "10:00", endTime: "09:00" }).error,
    /End time/
  );
  assert.match(
    parseTemplateInput({ title: "Task", plannedMinutes: 30, startTime: "10:00", endTime: "10:00" }).error,
    /End time/
  );
  assert.match(parseTemplateInput({ title: "Task", plannedMinutes: 30, status: "Done" }).error, /status/);
  assert.match(parseTemplateInput({ title: "Task", plannedMinutes: 30, withUserIds: "bad" }).error, /person/);
  assert.match(parseTemplateInput({ title: "Task", plannedMinutes: 30, withUserIds: ["bad"] }).error, /person/);
});
