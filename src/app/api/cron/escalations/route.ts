import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "");
  const want = Buffer.from(secret);
  return given.length === want.length && timingSafeEqual(given, want);
}

/**
 * GET /api/cron/escalations — meant to run every 10-15 minutes.
 *
 * Authorization: Bearer <CRON_SECRET>. Notifies a lead's owner once when a
 * handoff has sat past the company's response target, or an open lead has
 * had no activity in longer than the company's stale-lead threshold
 * (Settings → AI). Each lead is notified once per stretch of silence.
 */
export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { data, error } = await createAdminClient().rpc("escalate_leads");
  if (error) return NextResponse.json({ error: "Escalation failed" }, { status: 500 });
  return NextResponse.json(data);
}
