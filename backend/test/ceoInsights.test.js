import test from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  buildCeoAnalytics,
  buildFallbackInsights,
  normalizeAiInsights,
  normalizeTitle
} from "../src/utils/ceoInsights.js";

test("normalizeTitle lowercases and collapses punctuation", () => {
  assert.equal(normalizeTitle("  Check  Emails, MS Team & Reply! "), "check emails ms team reply");
});

test("addDays shifts ISO dates across months", () => {
  assert.equal(addDays("2026-12-26", -119), "2026-08-29");
  assert.equal(addDays("2026-12-26", 1), "2026-12-27");
});

test("analytics keeps category and department percentage math consistent", () => {
  const tasks = [
    { title: "Task A", category: "Assignment", plannedMinutes: 120, status: "Completed", user: { _id: "u1", name: "Asha", department: "Design" } },
    { title: "Task B", category: "Routine", plannedMinutes: 60, status: "Planned", user: { _id: "u2", name: "Ravi", department: "Accounts" } },
    { title: "Task C", category: "Assignment", plannedMinutes: 20, status: "Not Completed", user: { _id: "u2", name: "Ravi", department: "Accounts" } }
  ];
  const staff = [
    { _id: "u1", name: "Asha", department: "Design" },
    { _id: "u2", name: "Ravi", department: "Accounts" },
    { _id: "u3", name: "Meera", department: "HR" }
  ];
  const analytics = buildCeoAnalytics({ date: "2026-12-26", tasks, staff, historyTasks: tasks, projects: [] });

  assert.equal(analytics.snapshot.activeEmployees, 3);
  assert.equal(analytics.snapshot.submitted, 2);
  assert.equal(analytics.snapshot.missing, 1);
  assert.equal(analytics.participation.missingEmployees[0].name, "Meera");
  assert.equal(analytics.snapshot.totalMinutes, 200);

  assert.deepEqual(
    analytics.categories.map((c) => [c.name, c.hours, c.share]),
    [
      ["Assignment", 2.33, 70],
      ["Routine", 1, 30]
    ]
  );
  assert.deepEqual(
    analytics.departments.map((d) => [d.name, d.hours, d.share]),
    [
      ["Design", 2, 60],
      ["Accounts", 1.33, 40]
    ]
  );
});

test("analytics detects long-running, repetitive and delayed work", () => {
  const historyTasks = [];
  for (let i = 0; i < 18; i++) {
    historyTasks.push({
      title: "Daily Tally Entry",
      category: "Routine",
      date: addDays("2026-12-26", -i),
      plannedMinutes: 45,
      status: i === 0 ? "Not Completed" : "Completed",
      user: { _id: "u1", name: "Asha", department: "Accounts" }
    });
  }
  historyTasks.push({
    title: "Daily Tally Entry",
    category: "Routine",
    date: "2026-12-20",
    plannedMinutes: 30,
    status: "Not Completed",
    user: { _id: "u1", name: "Asha", department: "Accounts" }
  });

  const analytics = buildCeoAnalytics({
    date: "2026-12-26",
    tasks: historyTasks.filter((t) => t.date === "2026-12-26"),
    staff: [{ _id: "u1", name: "Asha", department: "Accounts" }],
    historyTasks,
    projects: []
  });

  const pattern = analytics.patterns.recurringTasks.find((p) => p.title === "Daily Tally Entry");
  assert.ok(pattern);
  assert.equal(pattern.occurrences, 19);
  assert.ok(pattern.spanDays >= 18);
  assert.equal(pattern.notCompleted, 2);
  assert.ok(analytics.patterns.longRunningTasks.length >= 1);
  assert.ok(analytics.patterns.repetitiveTasks.length >= 1);
  assert.ok(analytics.patterns.delayedTasks.length >= 1);

  const fallback = buildFallbackInsights(analytics);
  assert.equal(fallback.source, "fallback");
  assert.ok(fallback.insights.length >= 1);
  assert.ok(fallback.insights.every((i) => i.title && i.finding && i.action));
});

test("normalizeAiInsights sanitizes text and caps insights", () => {
  const raw = {
    summary: " Short\u00a0summary with \u2014 dash. ",
    insights: Array.from({ length: 8 }, (_, i) => ({
      priority: i === 0 ? "high" : "unknown",
      title: `Title ${i} \u2011 test`,
      finding: "Finding text",
      action: "Action text"
    })).concat([{ priority: "High", title: "", finding: "x", action: "y" }])
  };
  const normalized = normalizeAiInsights(raw);
  assert.equal(normalized.insights.length, 6);
  assert.equal(normalized.insights[0].priority, "High");
  assert.equal(normalized.insights[1].priority, "Medium");
  assert.equal(normalized.summary, "Short summary with - dash.");
  assert.equal(normalized.insights[0].title, "Title 0 - test");
  assert.equal(normalizeAiInsights({ summary: "", insights: [] }), null);
});
