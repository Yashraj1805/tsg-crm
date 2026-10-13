import { NextResponse } from "next/server";
import { integrationForRequest } from "@/lib/api-keys";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * GET /api/ai/due?limit=50 — an AI calling agent's work list.
 *
 * Header: x-api-key (an "ai_outcome" integration's key). Returns open leads in
 * the key's company that an AI is handling and whose follow-up is due,
 * oldest first. If the integration is tied to one AI agent, only that agent's
 * leads. The dialer calls them and posts each result to /api/ai/outcome.
 */
export async function GET(req: Request) {
  const integration = await integrationForRequest(req, "ai_outcome");
  if (!integration) return NextResponse.json({ error: "Invalid or missing x-api-key" }, { status: 401 });

  const limit = Math.min(Math.max(Number(new URL(req.url).searchParams.get("limit")) || 50, 1), 500);
  const { data, error } = await createAdminClient().rpc("ai_due_leads", {
    p_company: integration.company_id,
    p_ai_agent: integration.ai_agent_id,
    p_limit: limit,
  });
  if (error) return NextResponse.json({ error: "Could not load the queue" }, { status: 500 });
  return NextResponse.json({ leads: data ?? [] });
}
