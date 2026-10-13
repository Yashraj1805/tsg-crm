import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { runAllAutopilots } from "@/lib/ai/autopilot";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "");
  const want = Buffer.from(secret);
  return given.length === want.length && timingSafeEqual(given, want);
}

/**
 * GET /api/cron/ai-dispatch — the AI autopilot's heartbeat (every few minutes).
 *
 * Authorization: Bearer <CRON_SECRET>. In demo mode it simulates each due
 * call. Live dispatch to Rootle / Qcall needs their APIs connected (Phase 2),
 * so outside demo mode it refuses rather than pretending.
 */
export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (process.env.DEMO_MODE !== "1") {
    return NextResponse.json({ error: "Live AI dispatch needs Rootle / Qcall connected (Phase 2)." }, { status: 501 });
  }
  return NextResponse.json({ rounds: await runAllAutopilots() });
}
