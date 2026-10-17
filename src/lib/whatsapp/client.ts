import "server-only";

/**
 * Client for TSG's own WhatsApp platform (whatsapp.thesachdevgroup.com).
 *
 * One workspace, one API key and one webhook secret per company — GT and HH
 * aren't connected yet, so their env vars are blank and config() returns
 * null for them. Base URL: https://whatsapp.thesachdevgroup.com/v1,
 * auth: `Authorization: Bearer <key>`.
 */

export type WhatsAppConfig = { baseUrl: string; apiKey: string; webhookSecret: string | null };

export function whatsAppConfig(companyCode: string): WhatsAppConfig | null {
  const code = companyCode.toUpperCase();
  const baseUrl = process.env.WHATSAPP_API_BASE_URL;
  const apiKey = process.env[`WHATSAPP_API_KEY_${code}`];
  if (!baseUrl || !apiKey) return null;
  return { baseUrl, apiKey, webhookSecret: process.env[`WHATSAPP_WEBHOOK_SECRET_${code}`] || null };
}

export type WhatsAppTemplate = {
  name: string;
  language: string;
  category: string;
  status: string;
  body_text: string;
  header_format: string | null;
  variables: { header: number; body: number; buttons: number };
};

class WhatsAppApiError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
  }
}

async function call<T>(cfg: WhatsAppConfig, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${cfg.baseUrl}${path}`, {
    method,
    headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (!res.ok) throw new WhatsAppApiError(json?.error ?? json?.message ?? `${method} ${path} failed (${res.status})`, res.status);
  return json as T;
}

export async function listTemplates(cfg: WhatsAppConfig): Promise<WhatsAppTemplate[]> {
  const r = await call<{ data: WhatsAppTemplate[] }>(cfg, "GET", "/templates");
  return r.data.filter((t) => t.status === "APPROVED");
}

/** A template's body with {{1}}, {{2}}... filled in, for showing what was actually sent. */
export function renderTemplate(template: WhatsAppTemplate, variables?: Record<string, string>): string {
  return template.body_text.replace(/\{\{(\d+)\}\}/g, (match, n) => variables?.[n] ?? match);
}

/** Sends an approved template — the only way to open a new chat. */
export async function sendTemplate(
  cfg: WhatsAppConfig,
  input: { to: string; template: string; language?: string; variables?: Record<string, string> }
): Promise<{ id?: string }> {
  return call(cfg, "POST", "/messages/template", {
    to: input.to.replace(/^\+/, ""),
    template: input.template,
    language: input.language ?? "en",
    variables: input.variables ?? {},
  });
}

/** Free-form reply inside the 24-hour window — used for chatbot replies. */
export async function sendText(cfg: WhatsAppConfig, input: { to: string; body: string }): Promise<{ id?: string }> {
  return call(cfg, "POST", "/messages/text", { to: input.to.replace(/^\+/, ""), body: input.body });
}
