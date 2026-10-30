import "server-only";

/**
 * Thin client for the Bolna voice-AI platform (https://api.bolna.ai).
 *
 * One API key for the whole TSG Bolna account (BOLNA_API_KEY). Agents are
 * created and scripted directly in Bolna (see docs/BLUEPRINT.md §7 for how
 * the CRM's own AI providers are modelled) — this file only places calls and
 * reads their result back; it never creates or edits agents.
 */

const BASE_URL = "https://api.bolna.ai";

function apiKey(): string | null {
  return process.env.BOLNA_API_KEY || null;
}

class BolnaApiError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const key = apiKey();
  if (!key) throw new BolnaApiError("BOLNA_API_KEY is not set", 0);
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (!res.ok) throw new BolnaApiError(json?.message ?? `${method} ${path} failed (${res.status})`, res.status);
  return json as T;
}

export type BolnaCallResult = { execution_id: string; status: string };

/**
 * Places one outbound call. `userData` is echoed back verbatim in the
 * execution's `context_details.recipient_data` once the call finishes (and
 * in the webhook payload), so it doubles as how we find our way back to the
 * CRM lead — always include `lead_id` in it, even though the agent's own
 * script never references `{lead_id}`.
 */
export async function placeCall(input: {
  agentId: string;
  phone: string;
  userData: Record<string, string | null | undefined>;
}): Promise<BolnaCallResult> {
  const clean = Object.fromEntries(Object.entries(input.userData).filter(([, v]) => v != null && v !== "")) as Record<string, string>;
  return call<BolnaCallResult>("POST", "/call", {
    agent_id: input.agentId,
    recipient_phone_number: input.phone,
    user_data: clean,
  });
}

export type BolnaExecution = {
  id: string;
  agent_id: string;
  status: string;
  conversation_duration: number | null;
  transcript: string | null;
  summary: string | null;
  telephony_data?: { recording_url?: string | null };
  context_details?: { recipient_data?: Record<string, unknown> | null };
  extracted_data?: Record<string, unknown>;
};

export async function getExecution(executionId: string): Promise<BolnaExecution> {
  return call<BolnaExecution>("GET", `/executions/${executionId}`);
}

const FINAL_STATUSES = new Set(["completed", "no-answer", "busy", "failed", "canceled", "stopped", "error", "balance-low"]);
export function isFinalStatus(status: string): boolean {
  return FINAL_STATUSES.has(status);
}
