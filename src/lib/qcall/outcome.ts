import "server-only";

/**
 * Same outcome vocabulary as Bolna's (see src/lib/bolna/outcome.ts) --
 * every value here has a matching disposition_rules row, so
 * apply_call_outcome always finds a rule and a sane retry pace. QCall's
 * webhook body has no fixed schema: its fields are whatever we name them
 * in the dashboard (Assistants -> webhook -> Body Parameters), and QCall's
 * own AI fills each value from the transcript per the description we give
 * it there. We name one field "call_outcome" and describe it as "one of:
 * <these codes>" so the model returns a code directly, the same
 * hand-over-the-fact lesson learned building Bolna's script -- it is not
 * free text to interpret here.
 */
const KNOWN_CODES = new Set([
  "no_answer",
  "busy",
  "switched_off",
  "callback_requested",
  "interested",
  "appointment_booked",
  "wants_human",
  "complaint",
  "not_interested",
  "wrong_number",
  "do_not_call",
  "unclear",
]);

export function resolveOutcomeCode(raw: unknown): string {
  const v = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return KNOWN_CODES.has(v) ? v : "unclear";
}
