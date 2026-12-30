import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDirectoryRows,
  filterDirectoryRows,
  normalizeDirectoryPath
} from "../src/utils/directories.js";

test("normalizeDirectoryPath trims valid paths and clears blanks", () => {
  assert.deepEqual(normalizeDirectoryPath("  \\\\nas\\projects\\PRJ-001  "), {
    value: "\\\\nas\\projects\\PRJ-001"
  });
  assert.deepEqual(normalizeDirectoryPath("Z:\\Client Work\\Alpha"), {
    value: "Z:\\Client Work\\Alpha"
  });
  assert.deepEqual(normalizeDirectoryPath("   "), { value: "" });
  assert.deepEqual(normalizeDirectoryPath(undefined), { value: "" });
});

test("normalizeDirectoryPath rejects invalid values", () => {
  assert.match(normalizeDirectoryPath(123).error, /valid string/);
  assert.match(normalizeDirectoryPath("\\\\nas\\one\n\\\\nas\\two").error, /single line/);
  assert.match(normalizeDirectoryPath("a".repeat(1025)).error, /1024/);
});

test("buildDirectoryRows creates one row per person with a single shared path", () => {
  const updatedAt = new Date("2026-12-30T10:00:00.000Z");
  const users = [
    { _id: "u2", name: "Ravi", email: "ravi@example.com", department: "Accounts", active: true, nasPath: "\\\\nas\\ravi", nasPathUpdatedAt: updatedAt },
    { _id: "u1", name: "Asha", email: "asha@example.com", department: "Design", active: true, nasPath: "\\\\nas\\asha", nasPathUpdatedAt: updatedAt },
    { _id: "u3", name: "Noor", email: "noor@example.com", department: "Operations", active: false }
  ];
  const projects = [
    { _id: "p1", projectNumber: "PRJ-001", title: "Alpha", people: ["u1", "u2"] },
    { _id: "p2", projectNumber: "PRJ-002", title: "Beta", people: ["u1"] }
  ];

  const rows = buildDirectoryRows({ users, projects });
  assert.equal(rows.length, 3);
  assert.deepEqual(
    rows.map((row) => [
      row.user.name,
      row.path,
      row.projects.map((project) => project.projectNumber)
    ]),
    [
      ["Asha", "\\\\nas\\asha", ["PRJ-001", "PRJ-002"]],
      ["Noor", "", []],
      ["Ravi", "\\\\nas\\ravi", ["PRJ-001"]]
    ]
  );
  assert.equal(rows[0].updatedAt, updatedAt);
  assert.equal(rows[1].updatedAt, null);
  assert.equal(rows[1].user.active, false);
});

test("filterDirectoryRows filters by person, assigned project and search tokens", () => {
  const rows = buildDirectoryRows({
    users: [
      { _id: "u1", name: "Asha", email: "asha@example.com", department: "Design", nasPath: "\\\\nas\\asha" },
      { _id: "u2", name: "Ravi", email: "ravi@example.com", department: "Accounts", nasPath: "\\\\nas\\ravi" },
      { _id: "u3", name: "Noor", email: "noor@example.com", department: "Operations" }
    ],
    projects: [
      { _id: "p1", projectNumber: "PRJ-001", title: "Alpha", people: ["u1", "u2"] },
      { _id: "p2", projectNumber: "PRJ-002", title: "Beta", people: ["u1"] }
    ]
  });

  assert.equal(filterDirectoryRows(rows, { userId: "u1" }).length, 1);
  assert.equal(filterDirectoryRows(rows, { projectId: "p1" }).length, 2);
  assert.equal(filterDirectoryRows(rows, { projectId: "p2" }).length, 1);
  assert.equal(filterDirectoryRows(rows, { projectId: "missing" }).length, 0);
  assert.equal(filterDirectoryRows(rows, { q: "prj-001 asha" }).length, 1);
  assert.equal(filterDirectoryRows(rows, { q: "beta" }).length, 1);
  assert.equal(filterDirectoryRows(rows, { q: "accounts" }).length, 1);
  assert.equal(filterDirectoryRows(rows, { q: "nas\\asha" }).length, 1);
  assert.equal(filterDirectoryRows(rows, { userId: "u2", q: "alpha" }).length, 1);
  assert.equal(filterDirectoryRows(rows, { q: "noor" }).length, 1);
});
