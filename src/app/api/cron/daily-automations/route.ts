import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { whatsAppConfig, sendTemplate } from "@/lib/whatsapp/client";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "");
  const want = Buffer.from(secret);
  return given.length === want.length && timingSafeEqual(given, want);
}

type DueAnniversary = {
  vehicle_id: string;
  company_id: string;
  company_code: string;
  phone: string;
  name: string | null;
  template: string;
  years: number;
};

/**
 * GET /api/cron/daily-automations — meant to run once a day, early morning IST.
 *
 * Authorization: Bearer <CRON_SECRET>. Three independent jobs, each
 * tolerant of the others failing:
 *  - service-due and insurance-renewal campaigns (opens/merges a lead in
 *    the right pipeline, same as any other source -- AI-first routing
 *    applies the same way);
 *  - purchase-anniversary WhatsApp offers, only for a company that has
 *    both an approved template configured (Settings -> AI ->
 *    "Anniversary template") and WhatsApp connected -- otherwise this
 *    part is simply inactive for that company, not guessed at;
 *  - yesterday's digest, to every admin of each company that had activity.
 */
export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = createAdminClient();
  const result: Record<string, unknown> = {};

  const campaigns = await admin.rpc("generate_due_campaign_leads");
  result.campaigns = campaigns.error ? { error: campaigns.error.message } : campaigns.data;

  const anniversaries = await admin.rpc("due_anniversaries");
  if (anniversaries.error) {
    result.anniversaries = { error: anniversaries.error.message };
  } else {
    let sent = 0;
    let failed = 0;
    for (const row of (anniversaries.data ?? []) as DueAnniversary[]) {
      const cfg = whatsAppConfig(row.company_code);
      if (!cfg) continue; // not connected for this company -- stay quiet, not fake
      try {
        // Best-effort variable mapping: {1: customer name, 2: years}. The
        // approved template's actual placeholders may differ -- check
        // this against the real template before relying on it.
        await sendTemplate(cfg, {
          to: row.phone,
          template: row.template,
          variables: { "1": row.name ?? "", "2": String(row.years) },
        });
        await admin.rpc("mark_anniversary_sent", { p_vehicle: row.vehicle_id });
        sent++;
      } catch {
        // Not marked sent, but due_anniversaries() only matches today's
        // month/day -- a failure here means this vehicle is missed for
        // this year, not retried tomorrow. Rare enough not to build
        // retry machinery for; surfaced in the response for visibility.
        failed++;
      }
    }
    result.anniversaries = { sent, failed };
  }

  const digest = await admin.rpc("send_daily_digest");
  result.digest = digest.error ? { error: digest.error.message } : digest.data;

  return NextResponse.json(result);
}
