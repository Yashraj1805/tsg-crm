import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizePhone } from "./phone.ts";

test("Indian numbers in every common shape", () => {
  for (const s of ["9810000001", "98100 00001", "09810000001", "919810000001", "+91 98100-00001"]) {
    assert.equal(normalizePhone(s), "+919810000001", s);
  }
});

test("international numbers need a + or 00", () => {
  assert.equal(normalizePhone("+49 15774 791302"), "+4915774791302");
  assert.equal(normalizePhone("004915774791302"), "+4915774791302");
  assert.equal(normalizePhone("4915774791302"), null);
});

test("not a phone", () => {
  assert.equal(normalizePhone(""), null);
  assert.equal(normalizePhone("12345"), null);
  assert.equal(normalizePhone("5810000001"), null);
});
