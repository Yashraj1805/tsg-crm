import "server-only";
import type { BolnaExecution } from "@/lib/bolna/client";

/** disposition_rules.code values this integration ever produces. Every one of these — including
 * "unclear" — has a matching row in disposition_rules (see supabase/migrations), so apply_call_outcome
 * always finds a rule and a sane retry pace, even when Bolna's own classification is uncertain. */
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

/** Bolna's own call_outcome.objective value -> disposition_rules.code. Identity for every value our
 * ACR_Outbound_Outcome extraction can return; kept as a map so a future extraction with different
 * option spellings only needs a new entry here. */
function fromExtraction(objective: string | null | undefined): string | null {
  if (!objective) return null;
  const v = objective.toLowerCase();
  return KNOWN_CODES.has(v) ? v : null;
}

/** The call never had a real conversation — classify from the telephony status, not the transcript. */
function fromCallStatus(status: string): string {
  if (status === "no-answer") return "no_answer";
  if (status === "busy") return "busy";
  return "unclear"; // failed / canceled / stopped / error / balance-low — retried later, not guessed at.
}

export type ResolvedOutcome = {
  code: string;
  durationSec: number | null;
  recordingUrl: string | null;
  transcript: string | null;
  summary: string | null;
};

/** Turns one Bolna execution into what apply_call_outcome needs. Call only once a call has reached a
 * final status (see isFinalStatus in bolna/client.ts) — anything earlier has no transcript yet. */
export function resolveOutcome(execution: BolnaExecution): ResolvedOutcome {
  const extracted = execution.extracted_data as
    | { "Call Outcome"?: { ACR_Outbound_Outcome?: { objective?: string | null } } }
    | undefined;
  const fromModel = fromExtraction(extracted?.["Call Outcome"]?.ACR_Outbound_Outcome?.objective);
  const code = execution.status === "completed" ? fromModel ?? "unclear" : fromCallStatus(execution.status);
  return {
    code,
    durationSec: execution.conversation_duration != null ? Math.round(execution.conversation_duration) : null,
    recordingUrl: execution.telephony_data?.recording_url ?? null,
    transcript: execution.transcript ?? null,
    summary: execution.summary ?? null,
  };
}
