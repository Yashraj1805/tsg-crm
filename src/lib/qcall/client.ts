import "server-only";

/**
 * Thin client for the QCall voice-AI platform (https://api.qcall.ai),
 * used for Hans Hyundai's AI caller. One API key for the whole TSG QCall
 * workspace (QCALL_API_KEY), generated from the QCall dashboard ->
 * Integrations -> Rest API (not the separate MCP key under "AI Assistants
 * (MCP)" -- that one authenticates an MCP client, not this REST API).
 * Assistants and dialers are managed directly in QCall; this file only
 * places calls.
 *
 * Unlike Bolna, QCall has no "place one call, get an id back" endpoint: the
 * only API that rings a single number immediately is POST /playground/call,
 * and its response carries no call/execution id (confirmed against
 * docs.qcall.ai's OpenAPI spec). That means dispatch and the webhook can't
 * be joined by an id -- the webhook handler matches by phone number instead
 * (see src/app/api/webhooks/qcall/route.ts).
 */

const BASE_URL = "https://api.qcall.ai/api/v1";

function apiKey(): string | null {
  return process.env.QCALL_API_KEY || null;
}

class QcallApiError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const key = apiKey();
  if (!key) throw new QcallApiError("QCALL_API_KEY is not set", 0);
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { "x-api-key": key, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (!res.ok) throw new QcallApiError(json?.message ?? `${method} ${path} failed (${res.status})`, res.status);
  return json as T;
}

/**
 * Places one outbound call via QCall's Playground endpoint. QCall requires
 * first_name, last_name and email on every call even though a CRM lead
 * rarely has all three -- placeholders keyed off the phone number satisfy
 * the schema without claiming a real address or a name we don't have.
 */
export async function placeCall(input: {
  assistantId: string;
  dialerId: string;
  phone: string;
  fullName: string | null;
  description?: string;
}): Promise<void> {
  const digits = input.phone.replace(/\D/g, "");
  const [firstName, ...rest] = (input.fullName ?? "").trim().split(/\s+/).filter(Boolean);
  await call("POST", "/playground/call", {
    first_name: firstName || "Customer",
    last_name: rest.join(" ") || "Customer",
    email: `lead.${digits}@no-email.tsg-crm.invalid`,
    phone_number: [input.phone],
    assistant_id: input.assistantId,
    dialer_id: input.dialerId,
    description: input.description,
  });
}
