import { NextResponse } from "next/server";
import { integrationForRequest } from "@/lib/api-keys";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const MAX_BATCH = 500;
// Small deliveries (one form fill, one call) are turned into leads straight
// away so the AI can call within the minute; bigger batches wait for the
// worker (/api/cron/process-intake) so this request stays fast.
const INLINE_LIMIT = 20;

/**
 * POST /api/intake — lead sources push leads here.
 *
 * Header: x-api-key (an "intake" integration's key).
 * Body:   one lead object, an array of them, or { "leads": [...] }.
 *         Fields: phone (required), name, email, city, alt_phone, pipeline_kind,
 *         source_code, campaign, form_name, model_name, variant, branch_name,
 *         registration_no, vehicle_make, vehicle_model, budget, remarks,
 *         external_ref, exchange_required, finance_required, test_drive_requested.
 * The company comes from the key, never from the body.
 */
export async function POST(req: Request) {
  const integration = await integrationForRequest(req, "intake");
  if (!integration) return NextResponse.json({ error: "Invalid or missing x-api-key" }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }
  const leads: unknown[] = Array.isArray(body)
    ? body
    : body && typeof body === "object" && Array.isArray((body as { leads?: unknown }).leads)
      ? (body as { leads: unknown[] }).leads
      : [body];

  if (leads.length === 0 || leads.length > MAX_BATCH) {
    return NextResponse.json({ error: `Send between 1 and ${MAX_BATCH} leads per request` }, { status: 400 });
  }
  if (!leads.every((l) => l && typeof l === "object" && !Array.isArray(l))) {
    return NextResponse.json({ error: "Each lead must be a JSON object" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("intake_queue")
    .insert(
      leads.map((payload) => ({
        integration_id: integration.id,
        company_id: integration.company_id,
        payload,
      }))
    )
    .select("id");
  if (error) return NextResponse.json({ error: "Could not queue the leads" }, { status: 500 });

  let processed: unknown = null;
  if (leads.length <= INLINE_LIMIT) {
    const r = await admin.rpc("process_intake_batch", { p_limit: INLINE_LIMIT });
    processed = r.data ?? null;
  }

  return NextResponse.json(
    { queued: data?.length ?? 0, ids: (data ?? []).map((r: { id: number }) => r.id), processed },
    { status: 202 }
  );
}
