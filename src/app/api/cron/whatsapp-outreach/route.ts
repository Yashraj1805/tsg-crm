import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { whatsAppConfig, listTemplates, sendTemplate, renderTemplate } from "@/lib/whatsapp/client";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "");
  const want = Buffer.from(secret);
  return given.length === want.length && timingSafeEqual(given, want);
}

type DueOutreach = {
  lead_id: string;
  company_code: string;
  phone: string;
  name: string | null;
  step: "opening" | "nudge" | "final" | "escalate";
  template: string | null;
};

const STEP_OUTCOME = { opening: "opening_sent", nudge: "nudge_sent", final: "final_sent" } as const;

/**
 * GET /api/cron/whatsapp-outreach — meant to run every 10-15 minutes.
 *
 * Authorization: Bearer <CRON_SECRET>. Customers don't message first for
 * an AI-handled lead, so the webhook's reactive qualification never gets
 * a chance to run -- this is what actually puts the first message in
 * front of them. Each company runs its own sequence, each step only
 * firing once its template is configured (Settings -> AI):
 * opening -> (no reply, nudge_after_hours later) nudge -> (still no
 * reply, final_after_hours later) final -> (still no reply) handed to
 * a person. A reply at any point stops the sequence for that lead.
 */
export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("due_whatsapp_outreach");
  if (error) return NextResponse.json({ error: "Could not list due outreach" }, { status: 500 });

  const result = { sent: 0, escalated: 0, failed: 0 };
  const templateCache = new Map<string, Awaited<ReturnType<typeof listTemplates>>>();

  for (const row of (data ?? []) as DueOutreach[]) {
    if (row.step === "escalate") {
      await admin.rpc("handoff_lead", {
        p_lead: row.lead_id,
        p_reason: "No reply to WhatsApp outreach",
        p_actor: "ai_chatbot",
      });
      result.escalated++;
      continue;
    }

    const cfg = whatsAppConfig(row.company_code);
    if (!cfg || !row.template) continue; // not connected -- due_whatsapp_outreach already requires a configured template, so this is just defensive

    try {
      let templates = templateCache.get(row.company_code);
      if (!templates) {
        templates = await listTemplates(cfg);
        templateCache.set(row.company_code, templates);
      }
      const tpl = templates.find((t) => t.name === row.template);
      const variables = { "1": row.name ?? "" };
      await sendTemplate(cfg, { to: row.phone, template: row.template, variables });
      const body = tpl ? renderTemplate(tpl, variables) : `Sent template "${row.template}"`;
      await admin.rpc("log_whatsapp_outreach", { p_lead: row.lead_id, p_step: STEP_OUTCOME[row.step], p_body: body });
      result.sent++;
    } catch (err) {
      console.error("whatsapp-outreach", row.lead_id, row.step, err);
      result.failed++;
    }
  }

  return NextResponse.json(result);
}
