// One-off remediation: every lead created by the HH Bitrix bulk imports
// (Service, Insurance, Exchange, Capture -- scripts/import-bitrix-hh-*.mjs)
// went through create_or_merge_lead before skip_ai_routing existed
// (see supabase/migrations/0007_bulk_import_skip_ai_routing.sql for why
// that flag exists). Every one of them got handler='ai_caller' because
// all four of HH's pipelines share a default AI agent -- so they're all
// currently eligible for the AI autopilot's ai_due_leads() pickup,
// despite being historical Bitrix deals, not live enquiries.
//
// This resets handler/ai_agent_id/next_followup_at on those leads so
// they sit as plain historical records. Matches via source_id='bitrix'
// scoped to HH; safe to re-run (no-ops on anything already fixed).
//
//   node --env-file=.env.local scripts/fix-hh-bulk-import-ai-routing.mjs --dry-run
//   node --env-file=.env.local scripts/fix-hh-bulk-import-ai-routing.mjs --yes
import { createClient } from "@supabase/supabase-js";

const args = process.argv.slice(2);
const DRY = args.includes("--dry-run");
if (!DRY && !args.includes("--yes")) {
  console.error("Pass --dry-run to preview, or --yes to apply.");
  process.exit(1);
}

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  const { data: company } = await db.from("companies").select("id").eq("code", "HH").single();
  const { data: src } = await db.from("lead_sources").select("id").eq("code", "bitrix").eq("company_id", company.id).single();

  const { count: total } = await db
    .from("leads")
    .select("*", { count: "exact", head: true })
    .eq("company_id", company.id)
    .eq("source_id", src.id)
    .neq("handler", "human");
  console.log(`${total} bitrix-imported HH leads currently have a non-human handler.`);

  if (DRY) {
    console.log("Dry run -- no changes made. Re-run with --yes to apply.");
    return;
  }

  const { error, count } = await db
    .from("leads")
    .update({ handler: "human", ai_agent_id: null, next_followup_at: null }, { count: "exact" })
    .eq("company_id", company.id)
    .eq("source_id", src.id)
    .neq("handler", "human");
  if (error) throw error;
  console.log(`Fixed ${count} leads: handler -> human, ai_agent_id -> null, next_followup_at -> null.`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
