import { test } from "node:test";
import assert from "node:assert/strict";
import { autoMap, rowToPayload } from "./import-map.ts";

test("maps Bitrix and portal style headers", () => {
  const m = autoMap(["Lead ID", "Customer Name", "Mobile No.", "NEW CAR MODEL", "SHOWROOM LOCATION", "Lead Source", "Something else"]);
  assert.deepEqual(m, {
    "Lead ID": "external_ref",
    "Customer Name": "name",
    "Mobile No.": "phone",
    "NEW CAR MODEL": "model_name",
    "SHOWROOM LOCATION": "branch_name",
    "Lead Source": "source_name",
    "Something else": "",
  });
});

test("a field is only mapped once", () => {
  const m = autoMap(["Mobile", "Phone"]);
  assert.equal(m.Mobile, "phone");
  assert.equal(m.Phone, "");
});

test("row to payload keeps phone digits and skips blanks", () => {
  const p = rowToPayload(
    { Mobile: 9810000001, Name: "  Asha ", Budget: "₹15,00,000", City: "" },
    { Mobile: "phone", Name: "name", Budget: "budget", City: "city" },
    { company_code: "GT", pipeline_kind: "new_car" },
    7
  );
  assert.deepEqual(p, { company_code: "GT", pipeline_kind: "new_car", _row: 7, phone: "9810000001", name: "Asha", budget: 1500000 });
});
