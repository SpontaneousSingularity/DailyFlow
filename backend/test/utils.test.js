import test from "node:test";
import assert from "node:assert/strict";
import {
  isValidDate,
  validMinutes,
  isValidOptionalTime,
  normalizeTime,
  isValidEmail
} from "../src/utils/validate.js";
import { localDate, isLockedByTime, effectiveLocked } from "../src/utils/date.js";
import { csvCell, importKey } from "../src/routes/data.js";

test("isValidDate accepts real YYYY-MM-DD dates only", () => {
  assert.equal(isValidDate("2026-12-26"), true);
  assert.equal(isValidDate("2026-02-29"), false); // not a leap year
  assert.equal(isValidDate("2024-02-29"), true);
  assert.equal(isValidDate("26-12-2026"), false);
  assert.equal(isValidDate("2026-13-01"), false);
  assert.equal(isValidDate(""), false);
  assert.equal(isValidDate(null), false);
});

test("validMinutes accepts whole numbers from 1 to 1440", () => {
  assert.equal(validMinutes(30), 30);
  assert.equal(validMinutes("45"), 45);
  assert.equal(validMinutes(0), null);
  assert.equal(validMinutes(1441), null);
  assert.equal(validMinutes(12.5), null);
  assert.equal(validMinutes(""), null);
  assert.equal(validMinutes(undefined), null);
});

test("isValidOptionalTime validates HH:MM 24-hour times", () => {
  assert.equal(isValidOptionalTime(""), true);
  assert.equal(isValidOptionalTime("09:30"), true);
  assert.equal(isValidOptionalTime("23:59"), true);
  assert.equal(isValidOptionalTime("24:00"), false);
  assert.equal(isValidOptionalTime("9:30"), false);
  assert.equal(isValidOptionalTime("9:30 am"), true);
});

test("normalizeTime converts 12-hour and 24-hour times to HH:MM", () => {
  assert.equal(normalizeTime(""), "");
  assert.equal(normalizeTime(null), "");
  assert.equal(normalizeTime("09:10"), "09:10");
  assert.equal(normalizeTime("09:10 am"), "09:10");
  assert.equal(normalizeTime("9:10 AM"), "09:10");
  assert.equal(normalizeTime("12:00 am"), "00:00");
  assert.equal(normalizeTime("12:30 pm"), "12:30");
  assert.equal(normalizeTime("6:45 pm"), "18:45");
  assert.equal(normalizeTime("13:00 pm"), null);
  assert.equal(normalizeTime("25:00"), null);
  assert.equal(normalizeTime("soon"), null);
});

test("isValidEmail checks basic email shape", () => {
  assert.equal(isValidEmail("admin@dailyflow.local"), true);
  assert.equal(isValidEmail("not-an-email"), false);
});

test("lock rule: past dates locked, future dates open, manual override wins", () => {
  const today = localDate();
  const shift = (days) => {
    const d = new Date(`${today}T00:00:00.000Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  assert.equal(isLockedByTime(shift(-1)), true);
  assert.equal(isLockedByTime(shift(1)), false);
  assert.equal(effectiveLocked(shift(-1), { manualOverride: true, locked: false }), false);
  assert.equal(effectiveLocked(shift(1), { manualOverride: true, locked: true }), true);
});

test("csvCell escapes quotes/commas and neutralises formula injection", () => {
  assert.equal(csvCell("hello"), "hello");
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell("=SUM(A1)"), "'=SUM(A1)");
});

test("importKey differentiates tasks by owner, date, title, time and category", () => {
  const base = {
    user: "u1",
    date: "2026-12-26",
    title: "Report",
    plannedMinutes: 30,
    startTime: "09:00",
    endTime: "09:30",
    category: "Routine",
    project: null
  };
  assert.equal(importKey(base), importKey({ ...base, title: "report" }));
  assert.notEqual(importKey(base), importKey({ ...base, startTime: "10:00" }));
  assert.notEqual(importKey(base), importKey({ ...base, category: "Assignment" }));
});
