/**
 * Plausible AI call results for the demo, shaped exactly like the payload
 * the AI-outcome webhook accepts. Used by the "Simulate AI call" button and
 * the demo seed so the screens have realistic history before Rootle and
 * Qcall are connected.
 */

export const SIMULATABLE_CODES = [
  "no_answer",
  "busy",
  "switched_off",
  "callback_requested",
  "interested",
  "details_shared",
  "future_requirement",
  "hot_lead",
  "appointment_booked",
  "test_drive_booked",
  "wants_human",
  "not_interested",
  "wrong_number",
];

export const SIMULATOR_LABELS: Record<string, string> = {
  no_answer: "No answer",
  busy: "Busy",
  switched_off: "Switched off",
  callback_requested: "Asked for a callback",
  interested: "Interested",
  details_shared: "Price / details shared",
  future_requirement: "Needs it later",
  hot_lead: "Hot buyer",
  appointment_booked: "Appointment booked",
  test_drive_booked: "Test drive booked",
  wants_human: "Wants a person",
  not_interested: "Not interested",
  wrong_number: "Wrong number",
};

const UNREACHABLE = new Set(["no_answer", "busy", "switched_off"]);

export function simulatedOutcome(code: string, ctx: { model: string | null; name: string | null }) {
  const model = ctx.model ?? "the car";
  const who = ctx.name?.split(" ")[0] ?? "The customer";
  if (UNREACHABLE.has(code)) {
    return { code, channel: "call", direction: "outbound", duration_sec: 0 };
  }
  const summaries: Record<string, string> = {
    callback_requested: `${who} was driving and asked for a call back in two hours.`,
    interested: `${who} is interested in the ${model}; wants the on-road price and current offers.`,
    details_shared: `Shared on-road price and EMI options for the ${model} on WhatsApp. ${who} will discuss with family.`,
    future_requirement: `${who} plans to buy in 3-4 months; asked to be contacted closer to the festive season.`,
    hot_lead: `${who} has finalised the ${model}, has a budget ready and wants to talk about the booking today.`,
    appointment_booked: `${who} booked a showroom visit for Saturday 11:00 to see the ${model}.`,
    test_drive_booked: `${who} wants a home test drive of the ${model} on Sunday morning. Exchange: yes.`,
    wants_human: `${who} asked to speak to a sales consultant about a corporate discount.`,
    not_interested: `${who} already bought another car last week.`,
    wrong_number: `The person who answered does not know ${who}; number seems wrong.`,
  };
  const extracted: Record<string, unknown> = {};
  if (code === "test_drive_booked") {
    extracted.test_drive_requested = true;
    extracted.exchange_required = true;
  }
  if (code === "hot_lead") extracted.finance_required = true;
  if (code === "future_requirement") extracted.purchase_timeline = "3-4 months";
  return {
    code,
    channel: "call",
    direction: "outbound",
    duration_sec: 40 + Math.floor(Math.random() * 200),
    summary: summaries[code] ?? null,
    transcript: summaries[code] ? `AI: Namaste, this is TSG calling about your enquiry.\nCustomer: ...\n(${summaries[code]})` : null,
    extracted,
  };
}
