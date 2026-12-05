import { test } from "node:test";
import assert from "node:assert/strict";
import { displayPhone, formatDateKeyIST, formatINR, relativeTime } from "./utils.ts";

test("INR uses Indian grouping", () => {
  assert.equal(formatINR(1500000), "₹15,00,000");
});

test("Indian numbers display in two groups of five", () => {
  assert.equal(displayPhone("+919810000001"), "98100 00001");
  assert.equal(displayPhone("+4915774791302"), "+4915774791302");
});

test("relative time", () => {
  const now = Date.parse("2026-10-13T10:00:00Z");
  assert.equal(relativeTime("2026-10-13T10:05:00Z", now), "in 5 min");
  assert.equal(relativeTime("2026-10-13T08:00:00Z", now), "2 h ago");
  assert.equal(relativeTime("2026-10-10T10:00:00Z", now), "3 d ago");
});

test("date-only due dates roll over at midnight in India, not UTC", () => {
  assert.equal(formatDateKeyIST(new Date("2026-12-31T18:29:59Z")), "2026-12-31");
  assert.equal(formatDateKeyIST(new Date("2026-12-31T18:30:00Z")), "2027-01-01");
});
