import { test } from "node:test";
import assert from "node:assert/strict";
import { cursorFilter, decodeCursor, encodeCursor } from "./pagination.ts";

test("cursor round-trips", () => {
  const c = { t: "2026-10-13T10:00:00.123456+00:00", id: "9f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5b" };
  assert.deepEqual(decodeCursor(encodeCursor(c)), c);
});

test("garbage cursors are ignored rather than trusted", () => {
  assert.equal(decodeCursor(null), null);
  assert.equal(decodeCursor("not-base64-at-all!!"), null);
  assert.equal(decodeCursor(Buffer.from("2026-10-13|x),id.gt.0").toString("base64url")), null);
  assert.equal(decodeCursor(Buffer.from("yesterday|9f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5b").toString("base64url")), null);
});

test("filter seeks past the cursor row", () => {
  assert.equal(
    cursorFilter({ t: "2026-10-13T10:00:00Z", id: "9f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5b" }),
    "created_at.lt.2026-10-13T10:00:00Z,and(created_at.eq.2026-10-13T10:00:00Z,id.lt.9f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5b)"
  );
});
