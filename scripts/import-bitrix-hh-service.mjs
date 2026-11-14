// Import: HH's Bitrix24 "Free Service" deals (category 11) into the CRM's
// Hans Hyundai service pipeline. Incremental -- skips any deal whose ID is
// already a lead's external_ref, so re-running later only picks up what's
// new in Bitrix since the last run (this is a live category: new Free
// Service bookings land in it every day).
//
//   node --env-file=.env.local scripts/import-bitrix-hh-service.mjs --limit 50
//   node --env-file=.env.local scripts/import-bitrix-hh-service.mjs --all --yes
//
// Needs BITRIX_WEBHOOK_URL (the inbound REST webhook base, ending in /),
// NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment.
import { createClient } from "@supabase/supabase-js";

const BITRIX = (process.env.BITRIX_WEBHOOK_URL || "").replace(/\/?$/, "/");
const CATEGORY_ID = 11; // Free Service
const args = process.argv.slice(2);
const ALL = args.includes("--all");
const LIMIT = ALL ? Infinity : Number(args.find((a) => /^\d+$/.test(a)) ?? 50);

if (!BITRIX) {
  console.error("Set BITRIX_WEBHOOK_URL in .env.local (the inbound webhook base URL).");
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
  const url = new URL(BITRIX + method + ".json");
  const res = await fetch(url, {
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

// Field codes are specific to this Bitrix category's template -- re-audit
// via crm.deal.fields when adapting this script for another category
// (Insurance, Exchange...), they won't be the same codes.
const TEMPERATURE = { 2865: "hot", 2867: "warm", 2869: "cold" };
const BRANCH = { 3557: "Motinagar Service", 3559: "Naraina Service", 3561: "Badli Service", 3819: "Zakhira Service" };
const SERVICE_TYPE = {
  3327: "1st FS Due", 3329: "2nd FS Due", 3331: "3rd FS Due", 3565: "4th FS Due",
  3333: "Paid Service", 5291: "Running Repair", 5293: "Accidental Repair", 5325: "Free Service",
};

// Bitrix stage (within category 11) -> our stage name + category. Anything
// not listed stays in the pipeline's default "New" open stage.
const STAGE_MAP = {
  "C11:PREPAYMENT_INVOIC": ["Not Reachable", "open"],
  "C11:UC_1R16FP": ["Follow-up", "open"],
  "C11:EXECUTING": ["Appointment", "open"],
  "C11:FINAL_INVOICE": ["Appointment", "open"],
  "C11:UC_KA8J2B": ["Follow-up", "open"],
  "C11:UC_9YY29O": ["Appointment", "open"],
  "C11:UC_69K1ZK": ["Follow-up", "open"],
  "C11:UC_ZPAZV0": ["Lost", "lost"],
  "C11:UC_GX2BIY": ["Vehicle Reported", "open"],
  "C11:UC_Y1PGE8": ["Not Reachable", "open"],
  "C11:UC_JVWTFD": ["Follow-up", "open"],
  "C11:WON": ["Service Done", "won"],
  "C11:LOSE": ["Lost", "lost"],
  "C11:DUPLICATE": ["Junk", "junk"],
};

async function fetchAllDeals(limit) {
  const deals = [];
  let start = 0;
  while (deals.length < limit) {
    const page = await bx("crm.deal.list", {
      filter: { CATEGORY_ID },
      select: [
        "ID", "CONTACT_ID", "STAGE_ID", "TITLE", "COMMENTS", "UF_CRM_REG_KEY", "UF_CRM_VIN_KEY",
        "UF_CRM_693276392FCB4", // temperature
        "UF_CRM_1779510105186", // service type
        "UF_CRM_1780554360", // vehicle model (text match, not the option ID -- the enum list is huge)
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
  return deals.slice(0, limit);
}

async function fetchContacts(ids) {
  const byId = new Map();
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const page = await bx("crm.contact.list", {
      filter: { ID: chunk },
      select: ["ID", "NAME", "LAST_NAME", "PHONE"],
    });
    for (const c of page.result) byId.set(c.ID, c);
  }
  return byId;
}

async function main() {
  const { data: company } = await db.from("companies").select("id").eq("code", "HH").single();
  const { data: src } = await db.from("lead_sources").select("id").eq("code", "bitrix").eq("company_id", company.id).single();
  const knownRefs = await existingExternalRefs(company.id, src.id);
  const { data: stages } = await db
    .from("stages")
    .select("id, name, category")
    .eq(
      "pipeline_id",
      (await db.from("pipelines").select("id").eq("company_id", company.id).eq("kind", "service").single()).data.id
    );
  const stageByName = new Map(stages.map((s) => [s.name, s]));
  const { data: models } = await db.from("vehicle_models").select("model").or(`company_id.eq.${company.id},company_id.is.null`);
  const modelsByLength = [...models].sort((a, b) => b.model.length - a.model.length);
  const modelOptions = await enumOptionMap("UF_CRM_1780554360");

  console.log(`Fetching ${ALL ? "all" : LIMIT} Free Service deals from Bitrix...`);
  const allDeals = await fetchAllDeals(LIMIT);
  const deals = allDeals.filter((d) => !knownRefs.has(String(d.ID)));
  console.log(`Got ${allDeals.length} deals, ${allDeals.length - deals.length} already imported -- ${deals.length} new. Fetching their contacts...`);
  const contactIds = [...new Set(deals.map((d) => d.CONTACT_ID).filter(Boolean))];
  const contacts = await fetchContacts(contactIds);

  const rows = [];
  const skipped = { noContact: 0, noPhone: 0 };
  for (const d of deals) {
    const c = contacts.get(d.CONTACT_ID);
    if (!c) {
      skipped.noContact++;
      continue;
    }
    const phone = c.PHONE?.[0]?.VALUE;
    if (!phone) {
      skipped.noPhone++;
      continue;
    }
    const modelText = modelOptions[d.UF_CRM_1780554360] || "";
    const matchedModel = modelsByLength.find((m) => modelText.toLowerCase().includes(m.model.toLowerCase()));
    const serviceType = SERVICE_TYPE[d.UF_CRM_1779510105186];
    const note = [serviceType, d.UF_CRM_1788849468948, d.COMMENTS].filter(Boolean).join(" -- ");

    rows.push({
      company_code: "HH",
      pipeline_kind: "service",
      phone,
      name: [c.NAME, c.LAST_NAME].filter(Boolean).join(" ") || undefined,
      source_code: "bitrix",
      campaign: "Free Service",
      external_ref: d.ID,
      registration_no: d.UF_CRM_REG_KEY || undefined,
      created_via: "integration",
      skip_ai_routing: true,
      temperature: TEMPERATURE[d.UF_CRM_693276392FCB4] || undefined,
      branch_name: BRANCH[d.UF_CRM_1780982695624] || undefined,
      model_name: matchedModel?.model || undefined,
      remarks: note ? note.slice(0, 4000) : undefined,
      _row: d.ID,
      _stage_id: d.STAGE_ID,
    });
  }
  console.log(`Mapped ${rows.length} rows (skipped ${skipped.noContact} with no contact, ${skipped.noPhone} with no phone).`);

  let created = 0;
  let duplicates = 0;
  const errors = [];
  for (let i = 0; i < rows.length; i += 500) {
    const batch = rows.slice(i, i + 500).map(({ _row, _stage_id, ...r }) => ({ ...r, _row }));
    const { data, error } = await db.rpc("import_leads", { p_rows: batch });
    if (error) throw error;
    created += data.created;
    duplicates += data.duplicates;
    errors.push(...data.errors);
    console.log(`  batch ${i / 500 + 1}: +${data.created} created, +${data.duplicates} duplicates, ${data.errors.length} errors`);
  }
  console.log(`Imported: ${created} created, ${duplicates} merged as duplicates, ${errors.length} errors.`);
  if (errors.length) console.log("First few errors:", errors.slice(0, 5));

  // Correct the stage for deals that aren't in Bitrix's starting stage --
  // import_leads always opens a lead in the pipeline's first (open) stage.
  // current_user is service_role here, not 'authenticated', so the
  // leads_before_write trigger allows a direct stage change (see
  // docs/CONVENTIONS.md: that trigger only blocks the browser).
  const toFix = rows.filter((r) => STAGE_MAP[r._stage_id]);
  if (toFix.length) {
    console.log(`Correcting stage for ${toFix.length} non-default deals...`);
    let fixed = 0;
    let failed = 0;
    let i = 0;
    await Promise.all(
      Array.from({ length: 10 }, async () => {
        while (i < toFix.length) {
          const r = toFix[i++];
          const [stageName, category] = STAGE_MAP[r._stage_id];
          const stage = stageByName.get(stageName);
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
  }

  console.log("\nDone.");
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
