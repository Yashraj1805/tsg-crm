import { test } from "node:test";
import assert from "node:assert/strict";
import { chatbotReply, detectIntent, detectModel, inCallingWindow, nextBestAction, qaFlags, type Knowledge } from "./brain.ts";

const KB: Knowledge[] = [
  { kind: "price", title: "Hyundai Creta", body: "", model: "Creta", data: { ex_showroom: 1100000, on_road: 1290000 } },
  { kind: "offer", title: "Festive offer", body: "Free accessories kit", model: null, data: {} },
];
const ctx = { company: "Hans Hyundai", models: ["Creta", "Creta N Line", "Venue"], knowledge: KB, currentModel: null, isWorkshop: false };

test("intents in English and Hinglish", () => {
  assert.equal(detectIntent("Creta ka on road price kitna hai?"), "price");
  assert.equal(detectIntent("test drive chahiye kal"), "test_drive");
  assert.equal(detectIntent("EMI kitni banegi"), "finance");
  assert.equal(detectIntent("please don't call me again"), "stop");
  assert.equal(detectIntent("I want to talk to a person"), "human");
  assert.equal(detectIntent("car servicing book karni hai"), "service");
  assert.equal(detectIntent("asdfgh"), "unknown");
});

test("longest model name wins", () => {
  assert.equal(detectModel("creta n line price?", ctx.models), "Creta N Line");
  assert.equal(detectModel("creta price?", ctx.models), "Creta");
});

test("price comes from the knowledge base, never made up", () => {
  const r = chatbotReply("creta price kitna hai", ctx);
  assert.equal(r.code, "details_shared");
  assert.match(r.reply, /₹12,90,000/);
  const v = chatbotReply("venue price?", ctx);
  assert.doesNotMatch(v.reply, /₹/, "no price in the knowledge base -> no number quoted");
});

test("guardrails: no discount promised, people for complaints and requests", () => {
  const d = chatbotReply("best discount on creta?", ctx);
  assert.equal(d.code, "hot_lead");
  assert.doesNotMatch(d.reply, /\d+%|₹/);
  assert.equal(chatbotReply("worst service ever, complaint", ctx).code, "complaint");
  assert.equal(chatbotReply("stop messaging me", ctx).code, "do_not_call");
});

test("test drive without a model asks which one", () => {
  const r = chatbotReply("can I get a test drive", ctx);
  assert.equal(r.code, undefined);
  assert.match(r.reply, /Which model/);
  assert.equal(chatbotReply("test drive of venue please", ctx).code, "test_drive_booked");
});

test("next best action", () => {
  const base = { stage_category: "open", needs_human: false, handoff_reason: null, handoff_at: null, handler: "human", next_followup_at: null, attempts: 0, finance_required: null, exchange_required: null, test_drive_requested: null, temperature: null } as const;
  const now = Date.parse("2026-10-14T10:00:00Z");
  const late = nextBestAction({ ...base, needs_human: true, handoff_reason: "Hot buyer", handoff_at: "2026-10-14T09:30:00Z" }, null, 15, now);
  assert.equal(late?.urgent, true);
  assert.match(late!.text, /waiting 30 min/);
  assert.match(nextBestAction({ ...base, attempts: 3 }, "Not Reachable")!.text, /WhatsApp/);
  assert.equal(nextBestAction({ ...base, stage_category: "won" }, "Booked"), null);
});

test("QA flags", () => {
  assert.deepEqual(qaFlags({ outcome: "interested", duration_sec: 8, summary: null }), ["too_short", "no_summary"]);
  assert.deepEqual(qaFlags({ outcome: "no_answer", duration_sec: 0, summary: null }), []);
});

test("calling window is IST", () => {
  assert.equal(inCallingWindow("10:00", "20:00", new Date("2026-10-14T05:00:00Z")), true); // 10:30 IST
  assert.equal(inCallingWindow("10:00", "20:00", new Date("2026-10-14T15:00:00Z")), false); // 20:30 IST
});
