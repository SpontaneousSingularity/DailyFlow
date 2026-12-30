import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDirectoryRows,
  directoryKey,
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

test("buildDirectoryRows creates one row per person and project membership", () => {
  const projects = [
    {
      _id: "p1",
      projectNumber: "PRJ-001",
      title: "Alpha",
      people: [
        { _id: "u1", name: "Asha", email: "asha@example.com", department: "Design", active: true },
        { _id: "u2", name: "Ravi", email: "ravi@example.com", department: "Accounts", active: true }
      ]
    },
    {
      _id: "p2",
      projectNumber: "PRJ-002",
      title: "Beta",
      people: [
        { _id: "u1", name: "Asha", email: "asha@example.com", department: "Design", active: true }
      ]
    }
  ];
  const directories = [
    { _id: "d1", user: "u1", project: "p1", path: "\\\\nas\\alpha\\asha" },
    { _id: "d2", user: "u2", project: "p1", path: "\\\\nas\\alpha\\ravi" },
    { _id: "d3", user: "u1", project: "p3", path: "\\\\nas\\orphan" }
  ];

  const rows = buildDirectoryRows({ projects, directories });
  assert.equal(rows.length, 3);
  assert.deepEqual(
    rows.map((r) => [r.user.name, r.project.projectNumber, r.path]),
    [
      ["Asha", "PRJ-001", "\\\\nas\\alpha\\asha"],
      ["Asha", "PRJ-002", ""],
      ["Ravi", "PRJ-001", "\\\\nas\\alpha\\ravi"]
    ]
  );
  assert.equal(directoryKey("u1", "p1"), "u1|p1");
});

test("filterDirectoryRows filters by person, project and search tokens", () => {
  const rows = buildDirectoryRows({
    projects: [
      {
        _id: "p1",
        projectNumber: "PRJ-001",
        title: "Alpha",
        people: [
          { _id: "u1", name: "Asha", email: "asha@example.com", department: "Design" },
          { _id: "u2", name: "Ravi", email: "ravi@example.com", department: "Accounts" }
        ]
      }
    ],
    directories: [{ user: "u1", project: "p1", path: "\\\\nas\\alpha\\asha" }]
  });

  assert.equal(filterDirectoryRows(rows, { userId: "u1" }).length, 1);
  assert.equal(filterDirectoryRows(rows, { projectId: "p1" }).length, 2);
  assert.equal(filterDirectoryRows(rows, { projectId: "missing" }).length, 0);
  assert.equal(filterDirectoryRows(rows, { q: "prj-001 asha" }).length, 1);
  assert.equal(filterDirectoryRows(rows, { q: "accounts" }).length, 1);
  assert.equal(filterDirectoryRows(rows, { q: "nas\\alpha" }).length, 1);
  assert.equal(filterDirectoryRows(rows, { userId: "u2", q: "alpha" }).length, 1);
});
