// Import: HH's Bitrix24 "Exchange" deals (category 9) into the CRM. Unlike
// Service/Insurance, this category is mixed -- each deal carries a
// classification field (UF_CRM_6853B3E84C12D) saying what the enquiry is
// actually about, so every deal is routed to its own pipeline_kind instead
// of one fixed pipeline for the whole script. Incremental -- skips any deal
// whose ID is already a lead's external_ref, so re-running later only
// picks up what's new in Bitrix since the last run.
//
//   node --env-file=.env.local scripts/import-bitrix-hh-exchange.mjs --limit 50
//   node --env-file=.env.local scripts/import-bitrix-hh-exchange.mjs --all --yes
import { createClient } from "@supabase/supabase-js";

const BITRIX = (process.env.BITRIX_WEBHOOK_URL || "").replace(/\/?$/, "/");
const CATEGORY_ID = 9; // Exchange
const args = process.argv.slice(2);
const ALL = args.includes("--all");
const LIMIT = ALL ? Infinity : Number(args.find((a) => /^\d+$/.test(a)) ?? 50);

if (!BITRIX) {
  console.error("Set BITRIX_WEBHOOK_URL in .env.local.");
  process.exit(1);
}
if (ALL && !args.includes("--yes")) {
  console.error("Pass --yes with --all to confirm a full import.");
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

async function enumOptionMap(fieldCode) {
  const { result } = await bx("crm.deal.fields", {});
  const map = {};
  for (const item of result[fieldCode]?.items ?? []) map[item.ID] = item.VALUE;
  return map;
}

// Every Bitrix deal ID already represented as a lead's external_ref, so a
// re-run only processes what's new. Paginated past Supabase's 1000-row cap.
async function existingExternalRefs(companyId, sourceId) {
  const refs = new Set();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("leads")
      .select("external_ref")
      .eq("company_id", companyId)
      .eq("source_id", sourceId)
      .range(from, from + 999);
    if (error) throw error;
    for (const r of data) if (r.external_ref) refs.add(r.external_ref);
    if (data.length < 1000) break;
  }
  return refs;
}

const TEMPERATURE = { 2865: "hot", 2867: "warm", 2869: "cold" };

// UF_CRM_6853B3E84C12D: what the enquiry is actually about -- routes each
// deal to a different pipeline instead of one fixed kind for the script.
// 1975 ("Empty") has no leads in practice; deals with it (or anything
// unrecognised) are skipped rather than guessed into a pipeline.
const CLASSIFICATION_PIPELINE = { 641: "new_car", 643: "service", 693: "insurance", 695: "used_car" };

const BRANCH = {
  645: "Motinagar Showroom",
  647: "Motinagar Service",
  703: "Naraina Service",
  705: "Badli Service",
  1335: "Motinagar Insurance",
  1337: "H-Promise Motinagar",
  2939: "Motinagar Showroom", // Bitrix has this as a near-duplicate label of 645
};

// Stage names shared across all four target pipelines. "Cold" in Bitrix has
// no direct equivalent in any pipeline, so it's folded into "Not Reachable".
const STAGE_MAP = {
  "C9:PREPARATION": ["Follow-up", "open"],
  "C9:PREPAYMENT_INVOICE": ["Not Reachable", "open"],
  "C9:LOSE": ["Lost", "lost"],
};
// "Won" lands on a different stage name per pipeline (Service's is "Service
// Done", Insurance's is "Policy Issued", etc).
const WON_STAGE = { new_car: "Booked", service: "Service Done", insurance: "Policy Issued", used_car: "Purchased" };

async function fetchAllDeals(limit) {
  const deals = [];
  let start = 0;
  while (deals.length < limit) {
    const page = await bx("crm.deal.list", {
      filter: { CATEGORY_ID },
      select: [
        "ID", "CONTACT_ID", "STAGE_ID",
        "UF_CRM_6853B3E84C12D", // classification (routes to pipeline)
        "UF_CRM_6853B3E86ADA3", // branch
        "UF_CRM_693276392FCB4", // temperature
        "UF_CRM_685146AAEEFE4", // vehicle model (text value, not an ID)
        "UF_CRM_685E6ED02D037", // landing page / campaign text
        "UF_CRM_6864D4C183967", // email (webform leads only)
        "UF_CRM_6864D4C173A5C", // webform-entered phone, fallback if contact has none
      ],
      order: { ID: "ASC" },
      start,
    });
    deals.push(...page.result);
    if (!page.next) break;
    start = page.next;
  }
  return deals.slice(0, limit);
}

async function fetchContacts(ids) {
  const byId = new Map();
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const page = await bx("crm.contact.list", { filter: { ID: chunk }, select: ["ID", "NAME", "LAST_NAME", "PHONE"] });
    for (const c of page.result) byId.set(c.ID, c);
  }
  return byId;
}

async function main() {
  const { data: company } = await db.from("companies").select("id").eq("code", "HH").single();
  const { data: src } = await db.from("lead_sources").select("id").eq("code", "bitrix").eq("company_id", company.id).single();
  const knownRefs = await existingExternalRefs(company.id, src.id);
  const { data: pipelines } = await db.from("pipelines").select("id, kind").eq("company_id", company.id);
  const pipelineByKind = new Map(pipelines.map((p) => [p.kind, p.id]));
  const stagesByKind = new Map();
  for (const p of pipelines) {
    const { data: stages } = await db.from("stages").select("id, name, category").eq("pipeline_id", p.id);
    stagesByKind.set(p.kind, new Map(stages.map((s) => [s.name, s])));
  }
  const { data: models } = await db.from("vehicle_models").select("model").or(`company_id.eq.${company.id},company_id.is.null`);
  const modelsByLength = [...models].sort((a, b) => b.model.length - a.model.length);

  const modelOptions = await enumOptionMap("UF_CRM_685146AAEEFE4");

  console.log(`Fetching ${ALL ? "all" : LIMIT} Exchange deals from Bitrix...`);
  const allDeals = await fetchAllDeals(LIMIT);
  const deals = allDeals.filter((d) => !knownRefs.has(String(d.ID)));
  console.log(`Got ${allDeals.length} deals, ${allDeals.length - deals.length} already imported -- ${deals.length} new. Fetching their contacts...`);
  const contactIds = [...new Set(deals.map((d) => d.CONTACT_ID).filter(Boolean))];
  const contacts = await fetchContacts(contactIds);

  const rows = [];
  const skipped = { noPipeline: 0, noContact: 0, noPhone: 0 };
  for (const d of deals) {
    const pipeline_kind = CLASSIFICATION_PIPELINE[d.UF_CRM_6853B3E84C12D];
    if (!pipeline_kind || !pipelineByKind.has(pipeline_kind)) {
      skipped.noPipeline++;
      continue;
    }
    const c = contacts.get(d.CONTACT_ID);
    const phone = c?.PHONE?.[0]?.VALUE || d.UF_CRM_6864D4C173A5C;
    if (!c && !d.UF_CRM_6864D4C173A5C) {
      skipped.noContact++;
      continue;
    }
    if (!phone) {
      skipped.noPhone++;
      continue;
    }
    const modelText = modelOptions[d.UF_CRM_685146AAEEFE4] || "";
    const matchedModel = modelsByLength.find((m) => modelText.toLowerCase().includes(m.model.toLowerCase()));

    rows.push({
      company_code: "HH",
      pipeline_kind,
      phone,
      name: [c?.NAME, c?.LAST_NAME].filter(Boolean).join(" ") || undefined,
      email: d.UF_CRM_6864D4C183967 || undefined,
      source_code: "bitrix",
      campaign: (d.UF_CRM_685E6ED02D037 || "Exchange").trim().slice(0, 200),
      external_ref: d.ID,
      vehicle_make: matchedModel ? "Hyundai" : undefined,
      model_name: matchedModel?.model || undefined,
      temperature: TEMPERATURE[d.UF_CRM_693276392FCB4] || undefined,
      branch_name: BRANCH[d.UF_CRM_6853B3E86ADA3] || undefined,
      created_via: "integration",
      skip_ai_routing: true,
      _row: d.ID,
      _stage_id: d.STAGE_ID,
      _pipeline_kind: pipeline_kind,
    });
  }
  console.log(
    `Mapped ${rows.length} rows (skipped ${skipped.noPipeline} with no routable classification, ${skipped.noContact} with no contact, ${skipped.noPhone} with no phone).`
  );

  let created = 0;
  let duplicates = 0;
  const errors = [];
  for (let i = 0; i < rows.length; i += 500) {
    const batch = rows.slice(i, i + 500).map(({ _row, _stage_id, _pipeline_kind, ...r }) => ({ ...r, _row }));
    const { data, error } = await db.rpc("import_leads", { p_rows: batch });
    if (error) throw error;
    created += data.created;
    duplicates += data.duplicates;
    errors.push(...data.errors);
    console.log(`  batch ${i / 500 + 1}: +${data.created} created, +${data.duplicates} duplicates, ${data.errors.length} errors`);
  }
  console.log(`Imported: ${created} created, ${duplicates} merged as duplicates, ${errors.length} errors.`);
  if (errors.length) console.log("First few errors:", errors.slice(0, 5));

  console.log("Correcting stage for non-default deals...");
  let fixed = 0;
  let failed = 0;
  let i = 0;
  await Promise.all(
    Array.from({ length: 10 }, async () => {
      while (i < rows.length) {
        const r = rows[i++];
        let mapped = STAGE_MAP[r._stage_id];
        if (!mapped && r._stage_id === "C9:WON") mapped = [WON_STAGE[r._pipeline_kind], "won"];
        if (!mapped) continue;
        const [stageName, category] = mapped;
        const stage = stagesByKind.get(r._pipeline_kind)?.get(stageName);
        if (!stage) continue;
        const { error, count } = await db
          .from("leads")
          .update({ stage_id: stage.id, stage_category: category }, { count: "exact" })
          .eq("external_ref", String(r._row))
          .eq("company_id", company.id);
        if (error || !count) failed++;
        else fixed += count;
      }
    })
  );
  console.log(`Stage correction: ${fixed} fixed, ${failed} not found (likely duplicates merged into an existing lead).`);

  console.log("\nDone.");
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
