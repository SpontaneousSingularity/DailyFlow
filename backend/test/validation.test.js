import test from "node:test";
import assert from "node:assert/strict";
import {
  LIMITS,
  COMPANIES,
  isPlainObject,
  isValidEmail,
  isValidObjectId,
  isValidPassword,
  isValidTimeRange
} from "../src/utils/validate.js";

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

test("COMPANIES contains the two supported companies", () => {
  assert.deepEqual(COMPANIES, ["Dynovo Global Solutions", "BSSco"]);
});
