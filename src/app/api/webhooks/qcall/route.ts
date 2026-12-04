import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveOutcomeCode } from "@/lib/qcall/outcome";

export const dynamic = "force-dynamic";

/**
 * POST /api/webhooks/qcall?key=<QCALL_WEBHOOK_SECRET> -- delivery from
 * QCall when a call ends. Configured per-assistant in the QCall dashboard
 * (Assistants -> [assistant] -> Tools -> Add Webhook, trigger "on call
 * end"), not via the API -- QCall has no documented webhook endpoint. The
 * body fields read below (phone_number, call_outcome, call_duration,
 * call_summary, recording_url) are whatever we name them there; QCall's own
 * AI fills each value from the transcript per the description we give that
 * field (see src/lib/qcall/outcome.ts for call_outcome's exact wording).
 *
 * QCall's API returns no call/execution id anywhere (see
 * src/lib/qcall/client.ts), so unlike /api/webhooks/bolna this can't look
 * up the lead by id -- it matches the most recently updated open lead with
 * a matching phone number, scoped to companies that actually have a QCall
 * agent. That is a real (if rare) misattribution risk if two different
 * customers who share a phone number are both mid-call at once; accepted
 * as a tradeoff of QCall's API shape, not a bug to silently paper over.
 */
export async function POST(req: Request) {
  const secret = process.env.QCALL_WEBHOOK_SECRET;
  const given = new URL(req.url).searchParams.get("key");
  if (!secret || given !== secret) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }

  const phoneRaw = body.phone_number;
  const phoneDigits = typeof phoneRaw === "string" ? phoneRaw.replace(/\D/g, "").slice(-10) : "";
  if (phoneDigits.length !== 10) return NextResponse.json({ received: true, skipped: "no usable phone_number" });

  try {
    const admin = createAdminClient();

    const { data: qcallAgents } = await admin.from("ai_agents").select("company_id").eq("provider", "qcall");
    const companyIds = [...new Set((qcallAgents ?? []).map((a) => a.company_id).filter((v): v is string => v != null))];
    if (!companyIds.length) return NextResponse.json({ received: true, skipped: "no QCall-connected company" });

    const { data: customers } = await admin.from("customers").select("id").in("company_id", companyIds).like("phone", `%${phoneDigits}`);
    const customerIds = (customers ?? []).map((c) => c.id);
    if (!customerIds.length) return NextResponse.json({ received: true, skipped: "no customer with that phone" });

    const { data: lead } = await admin
      .from("leads")
      .select("id, ai_agent_id")
      .in("customer_id", customerIds)
      .eq("stage_category", "open")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!lead) return NextResponse.json({ received: true, skipped: "no matching open lead" });

    const { error } = await admin.rpc("apply_call_outcome", {
      p_lead: lead.id,
      p_provider: "qcall",
      p_ai_agent: lead.ai_agent_id,
      p: {
        code: resolveOutcomeCode(body.call_outcome),
        channel: "call",
        direction: "outbound",
        duration_sec: typeof body.call_duration === "number" ? Math.round(body.call_duration) : null,
        recording_url: typeof body.recording_url === "string" ? body.recording_url : null,
        transcript: null,
        summary: typeof body.call_summary === "string" ? body.call_summary : null,
      },
    });
    if (error) throw error;
  } catch (err) {
    console.error("qcall webhook", err);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}
