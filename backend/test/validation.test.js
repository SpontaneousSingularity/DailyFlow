import test from "node:test";
import assert from "node:assert/strict";
import {
  LIMITS,
  isPlainObject,
  isValidEmail,
  isValidObjectId,
  isValidPassword,
  isValidTimeRange
} from "../src/utils/validate.js";
import {
  deriveCompanyPrefix,
  deriveDepartmentInitial,
  formatProjectNumber,
  normalizeCompanyPrefix,
  normalizeDepartmentInitial
} from "../src/utils/projectCode.js";

test("isValidObjectId accepts only 24-character hex ids", () => {
  assert.equal(isValidObjectId("507f1f77bcf86cd799439011"), true);
  assert.equal(isValidObjectId(" 507f1f77bcf86cd799439011 "), true);
  assert.equal(isValidObjectId("507f1f77bcf86cd79943901"), false);
  assert.equal(isValidObjectId("not-an-id"), false);
  assert.equal(isValidObjectId({ $ne: null }), false);
  assert.equal(isValidObjectId(null), false);
});

test("isPlainObject rejects null, arrays and primitives", () => {
  assert.equal(isPlainObject({}), true);
  assert.equal(isPlainObject([]), false);
  assert.equal(isPlainObject(null), false);
  assert.equal(isPlainObject("text"), false);
  assert.equal(isPlainObject(5), false);
});

test("isValidPassword enforces minimum and maximum length", () => {
  assert.equal(isValidPassword("a".repeat(LIMITS.passwordMin)), true);
  assert.equal(isValidPassword("a".repeat(LIMITS.passwordMin - 1)), false);
  assert.equal(isValidPassword("a".repeat(LIMITS.passwordMax)), true);
  assert.equal(isValidPassword("a".repeat(LIMITS.passwordMax + 1)), false);
  assert.equal(isValidPassword(12345678), false);
});

test("isValidEmail rejects long and malformed addresses", () => {
  assert.equal(isValidEmail("user@example.com"), true);
  assert.equal(isValidEmail(`${"a".repeat(250)}@example.com`), false);
  assert.equal(isValidEmail("user@"), false);
  assert.equal(isValidEmail(null), false);
});

test("isValidTimeRange rejects equal and reversed times", () => {
  assert.equal(isValidTimeRange("", ""), true);
  assert.equal(isValidTimeRange("09:00", "10:00"), true);
  assert.equal(isValidTimeRange("10:00", "10:00"), false);
  assert.equal(isValidTimeRange("10:01", "10:00"), false);
});

test("project numbers use company prefix, department initial and padded sequence", () => {
  assert.equal(formatProjectNumber("BSSCo", "HR", 1), "BSSCo_HR_001");
  assert.equal(formatProjectNumber("DYN", "hr", 12), "DYN_HR_012");
  assert.equal(formatProjectNumber("DYN", "", 1), null);
  assert.equal(formatProjectNumber("", "HR", 1), null);
  assert.equal(normalizeCompanyPrefix(" BSS Co-1 "), "BSSCo1");
  assert.equal(normalizeDepartmentInitial(" hr "), "HR");
  assert.equal(deriveCompanyPrefix("Dynovo Global Solutions"), "DGS");
  assert.equal(deriveDepartmentInitial("HR"), "HR");
  assert.equal(deriveDepartmentInitial("Automation and BPI"), "AB");
});
