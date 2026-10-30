import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFinalStatus, type BolnaExecution } from "@/lib/bolna/client";
import { resolveOutcome } from "@/lib/bolna/outcome";

export const dynamic = "force-dynamic";

/**
 * POST /api/webhooks/bolna?key=<BOLNA_WEBHOOK_SECRET> — delivery from Bolna
 * (api.bolna.ai) with the execution payload, same shape as GET /executions/:id.
 * Set as the Rosy agent's agent_config.webhook_url.
 *
 * Bolna fires several POSTs per call as the status changes and does not
 * sign requests — it only calls from a fixed set of source IPs (see
 * docs/BLUEPRINT.md and Bolna's own docs) — so the shared secret in the
 * query string is this endpoint's only authentication. Non-final statuses
 * (queued/ringing/in-progress/call-disconnected) are accepted but ignored;
 * only "completed" and the hard-failure statuses carry a finished
 * transcript and are written to the CRM.
 *
 * The lead is found via `context_details.recipient_data.lead_id`, which is
 * whatever we sent as `user_data.lead_id` when placing the call (see
 * src/lib/bolna/dispatch.ts) — Bolna echoes `user_data` back verbatim.
 */
export async function POST(req: Request) {
  const secret = process.env.BOLNA_WEBHOOK_SECRET;
  const given = new URL(req.url).searchParams.get("key");
  if (!secret || given !== secret) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let execution: BolnaExecution;
  try {
    execution = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }

  if (!isFinalStatus(execution.status)) return NextResponse.json({ received: true, skipped: "not final yet" });

  const leadId = execution.context_details?.recipient_data?.lead_id;
  if (typeof leadId !== "string") return NextResponse.json({ received: true, skipped: "no lead_id in recipient_data" });

  try {
    const admin = createAdminClient();
    const { data: agent } = await admin.from("ai_agents").select("id").contains("config", { bolna_agent_id: execution.agent_id }).maybeSingle();
    const outcome = resolveOutcome(execution);
    const { error } = await admin.rpc("apply_call_outcome", {
      p_lead: leadId,
      p_provider: "other",
      p_ai_agent: agent?.id ?? null,
      p: {
        code: outcome.code,
        channel: "call",
        direction: "outbound",
        duration_sec: outcome.durationSec,
        recording_url: outcome.recordingUrl,
        transcript: outcome.transcript,
        summary: outcome.summary,
      },
    });
    if (error) throw error;
  } catch (err) {
    console.error("bolna webhook", execution.id, err);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 }); // non-2xx -> Bolna's own retry
  }
  return NextResponse.json({ received: true });
}
