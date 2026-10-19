// Enriches the already-imported HH Free Service leads (see
// import-bitrix-hh-service.mjs) with fields that import didn't capture:
// temperature, branch, interest model, and a remarks note built from the
// service type + Bitrix's free-text note field. Matches leads by
// external_ref (the Bitrix deal ID), so it's safe to re-run.
//
//   node --env-file=.env.local scripts/enrich-bitrix-hh-service.mjs
import { createClient } from "@supabase/supabase-js";

const BITRIX = (process.env.BITRIX_WEBHOOK_URL || "").replace(/\/?$/, "/");
const CATEGORY_ID = 11; // Free Service
if (!BITRIX) {
  console.error("Set BITRIX_WEBHOOK_URL in .env.local.");
  process.exit(1);
}

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function bx(method, params) {
  const res = await fetch(`${BITRIX}${method}.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const json = await res.json();
  if (json.error) throw new Error(`${method}: ${json.error_description || json.error}`);
  return json;
}

// Enumeration fields store an option ID, not its text (e.g. "4763" means
// "Creta") -- resolved once at startup rather than hardcoding Bitrix's
// 280+ model options here.
async function enumOptionMap(fieldCode) {
  const { result } = await bx("crm.deal.fields", {});
  const map = {};
  for (const item of result[fieldCode]?.items ?? []) map[item.ID] = item.VALUE;
  return map;
}

const TEMPERATURE = { 2865: "hot", 2867: "warm", 2869: "cold" };
const BRANCH = { 3557: "Motinagar Service", 3559: "Naraina Service", 3561: "Badli Service", 3819: "Zakhira Service" };
const SERVICE_TYPE = {
  3327: "1st FS Due", 3329: "2nd FS Due", 3331: "3rd FS Due", 3565: "4th FS Due",
  3333: "Paid Service", 5291: "Running Repair", 5293: "Accidental Repair", 5325: "Free Service",
};

async function fetchAllDeals() {
  const deals = [];
  let start = 0;
  for (;;) {
    const page = await bx("crm.deal.list", {
      filter: { CATEGORY_ID },
      select: [
        "ID", "COMMENTS",
        "UF_CRM_693276392FCB4", // temperature
        "UF_CRM_1779510105186", // service type
        "UF_CRM_1780554360", // vehicle model (text, since the enum list is huge and changes often)
        "UF_CRM_1780982695624", // branch
        "UF_CRM_1788849468948", // free-text note
      ],
      order: { ID: "ASC" },
      start,
    });
    deals.push(...page.result);
    if (!page.next) break;
    start = page.next;
  }
  return deals;
}

async function main() {
  const { data: company } = await db.from("companies").select("id").eq("code", "HH").single();
  const { data: branches } = await db.from("branches").select("id, name").eq("company_id", company.id);
  const branchIdByName = new Map(branches.map((b) => [b.name, b.id]));
  const { data: models } = await db.from("vehicle_models").select("id, model").or(`company_id.eq.${company.id},company_id.is.null`);
  // Longest model name first, so "Grand i10 Nios" matches before "i10".
  const modelsByLength = [...models].sort((a, b) => b.model.length - a.model.length);

  const modelOptions = await enumOptionMap("UF_CRM_1780554360");

  console.log("Fetching Free Service deals with enrichment fields...");
  const deals = await fetchAllDeals();
  console.log(`Got ${deals.length} deals. Enriching matching leads...`);

  let updated = 0;
  let notFound = 0;
  let i = 0;
  await Promise.all(
    Array.from({ length: 10 }, async () => {
      while (i < deals.length) {
        const d = deals[i++];
        const temperature = TEMPERATURE[d.UF_CRM_693276392FCB4] ?? null;
        const branchName = BRANCH[d.UF_CRM_1780982695624];
        const branch_id = branchName ? branchIdByName.get(branchName) : null;
        const serviceType = SERVICE_TYPE[d.UF_CRM_1779510105186];
        const modelText = modelOptions[d.UF_CRM_1780554360] || "";
        const match = modelsByLength.find((m) => modelText.toLowerCase().includes(m.model.toLowerCase()));
        const note = [serviceType, d.UF_CRM_1788849468948, d.COMMENTS].filter(Boolean).join(" -- ");

        const patch = {};
        if (temperature) patch.temperature = temperature;
        if (branch_id) patch.branch_id = branch_id;
        if (match) patch.interest_model_id = match.id;
        if (note) patch.remarks = note.slice(0, 4000);
        if (Object.keys(patch).length === 0) continue;

        const { error, count } = await db
          .from("leads")
          .update(patch, { count: "exact" })
          .eq("external_ref", String(d.ID))
          .eq("company_id", company.id);
        if (error || !count) notFound++;
        else updated += count;
      }
    })
  );
  console.log(`Enriched ${updated} leads (${notFound} not found -- merged into another lead as a duplicate).`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
