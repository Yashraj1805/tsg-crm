import { NextResponse } from "next/server";
import { z } from "zod";
import { integrationForRequest } from "@/lib/api-keys";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const outcomeSchema = z
  .object({
    lead_id: z.string().uuid().optional(),
    lead_no: z.string().max(40).optional(),
    code: z.string().regex(/^[a-z0-9_]{1,60}$/, "code must be lowercase letters, digits, underscores"),
    channel: z.enum(["call", "whatsapp", "sms"]).default("call"),
    direction: z.enum(["inbound", "outbound"]).default("outbound"),
    duration_sec: z.number().int().min(0).max(36000).optional(),
    recording_url: z.string().url().max(2000).startsWith("https://", "recording_url must be https").optional(),
    transcript: z.string().max(100_000).optional(),
    summary: z.string().max(4000).optional(),
    callback_at: z.string().datetime({ offset: true }).optional(),
    extracted: z
      .object({
        model_name: z.string().max(80).optional(),
        budget: z.number().nonnegative().max(1e9).optional(),
        test_drive_requested: z.boolean().optional(),
        exchange_required: z.boolean().optional(),
        finance_required: z.boolean().optional(),
        purchase_timeline: z.string().max(80).optional(),
        temperature: z.enum(["hot", "warm", "cold"]).optional(),
      })
      .partial()
      .optional(),
  })
  .refine((b) => b.lead_id || b.lead_no, { message: "lead_id or lead_no is required" });

/**
 * POST /api/ai/outcome — the result of an AI call or chat.
 *
 * Header: x-api-key (an "ai_outcome" integration's key). The lead must belong
 * to the key's company. The outcome code is matched against the outcome
 * rules (Settings → AI & calling), which move the stage, set hot/warm/cold,
 * schedule the next attempt and hand off to a person when needed.
 */
export async function POST(req: Request) {
  const integration = await integrationForRequest(req, "ai_outcome");
  if (!integration) return NextResponse.json({ error: "Invalid or missing x-api-key" }, { status: 401 });

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }
  const parsed = outcomeSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid body" }, { status: 400 });
  }
  const { lead_id, lead_no, ...p } = parsed.data;

  const admin = createAdminClient();
  let q = admin.from("leads").select("id").eq("company_id", integration.company_id);
  q = lead_id ? q.eq("id", lead_id) : q.eq("lead_no", lead_no!);
  const { data: lead } = await q.maybeSingle();
  // Same answer for "no such lead" and "another company's lead".
  if (!lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 });

  const { data, error } = await admin.rpc("apply_call_outcome", {
    p_lead: lead.id,
    p_provider: integration.provider,
    p_ai_agent: integration.ai_agent_id,
    p,
  });
  if (error) return NextResponse.json({ error: "Could not apply the outcome" }, { status: 500 });
  return NextResponse.json({ lead_id: lead.id, ...data });
}
