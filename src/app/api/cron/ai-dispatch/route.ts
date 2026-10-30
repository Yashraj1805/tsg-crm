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
 * call. Outside demo mode, runAiRound places a real call only for leads
 * whose AI agent is a connected Bolna agent; leads on a provider that isn't
 * connected yet (Rootle / Qcall, Phase 2) are simply left for a later round.
 */
export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ rounds: await runAllAutopilots() });
}
