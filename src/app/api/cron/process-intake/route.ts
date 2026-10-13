import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // unset = refuse everything
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * GET /api/cron/process-intake — drains the intake queue.
 *
 * Authorization: Bearer <CRON_SECRET>. Processes batches until the queue is
 * empty or ~45 seconds have passed. Safe to run several at once: the worker
 * takes rows with SKIP LOCKED.
 */
export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = createAdminClient();
  const started = Date.now();
  const total = { created: 0, duplicates: 0, failed: 0, batches: 0 };
  while (Date.now() - started < 45_000) {
    const { data, error } = await admin.rpc("process_intake_batch", { p_limit: 500 });
    if (error) return NextResponse.json({ error: "Worker failed", ...total }, { status: 500 });
    total.batches += 1;
    total.created += data.created;
    total.duplicates += data.duplicates;
    total.failed += data.failed;
    if (data.created + data.duplicates + data.failed < 500) break;
  }
  return NextResponse.json(total);
}
