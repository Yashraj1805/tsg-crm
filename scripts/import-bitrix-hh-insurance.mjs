// Import: HH's Bitrix24 "Insurance" deals (category 17) into the CRM's Hans
// Hyundai insurance pipeline. Same shape as import-bitrix-hh-service.mjs --
// see that file for the detailed notes. Incremental -- skips any deal
// whose ID is already a lead's external_ref, so re-running later only
// picks up what's new in Bitrix since the last run.
//
//   node --env-file=.env.local scripts/import-bitrix-hh-insurance.mjs --limit 50
//   node --env-file=.env.local scripts/import-bitrix-hh-insurance.mjs --all --yes
import { createClient } from "@supabase/supabase-js";

const BITRIX = (process.env.BITRIX_WEBHOOK_URL || "").replace(/\/?$/, "/");
const CATEGORY_ID = 17; // Insurance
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

// Enumeration fields store an option ID, not its text -- resolved via
// crm.deal.fields at runtime rather than hardcoded (bit us on the service
// import: don't repeat that).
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

// Bitrix stage (within category 17) -> our stage name. Anything not listed
// stays in the pipeline's default "New" open stage.
const STAGE_MAP = {
  "C17:PREPARATION": "Not Reachable",
  "C17:PREPAYMENT_INVOIC": "Follow-up",
  "C17:EXECUTING": "Quotation Sent",
  "C17:FINAL_INVOICE": "Follow-up",
  "C17:UC_L5LKRX": "Follow-up",
  "C17:WON": "Policy Issued",
  "C17:LOSE": "Lost",
  "C17:DUPLICATE": "Junk",
};
const STAGE_CATEGORY = { "Policy Issued": "won", Lost: "lost", Junk: "junk" };

async function fetchAllDeals(limit) {
  const deals = [];
  let start = 0;
  while (deals.length < limit) {
    const page = await bx("crm.deal.list", {
      filter: { CATEGORY_ID },
      select: [
        "ID", "CONTACT_ID", "STAGE_ID",
        "UF_CRM_1779687932032", // registration no
        "UF_CRM_1780554958426", // VIN
        "UF_CRM_1780912425501", // city
        "UF_CRM_1786077782211", // vehicle model
        "UF_CRM_693276392FCB4", // temperature
        "UF_CRM_1785843231942", // previous insurer
        "UF_CRM_1785843341107", // policy type
        "UF_CRM_1784876204269", // loss reason (plain text)
        "UF_CRM_1785842661448", // renewal/policy date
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
  const { data: pipeline } = await db.from("pipelines").select("id").eq("company_id", company.id).eq("kind", "insurance").single();
  const { data: stages } = await db.from("stages").select("id, name, category").eq("pipeline_id", pipeline.id);
  const stageByName = new Map(stages.map((s) => [s.name, s]));
  const { data: models } = await db.from("vehicle_models").select("model").or(`company_id.eq.${company.id},company_id.is.null`);
  const modelsByLength = [...models].sort((a, b) => b.model.length - a.model.length);

  const modelOptions = await enumOptionMap("UF_CRM_1786077782211");
  const insurerOptions = await enumOptionMap("UF_CRM_1785843231942");
  const policyTypeOptions = await enumOptionMap("UF_CRM_1785843341107");

  console.log(`Fetching ${ALL ? "all" : LIMIT} Insurance deals from Bitrix...`);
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
    const modelText = modelOptions[d.UF_CRM_1786077782211] || "";
    const matchedModel = modelsByLength.find((m) => modelText.toLowerCase().includes(m.model.toLowerCase()));
    const insurer = insurerOptions[d.UF_CRM_1785843231942];
    const policyType = policyTypeOptions[d.UF_CRM_1785843341107];
    const note = [policyType, insurer && `Previous insurer: ${insurer}`, d.UF_CRM_1784876204269].filter(Boolean).join(" -- ");

    rows.push({
      company_code: "HH",
      pipeline_kind: "insurance",
      phone,
      name: [c.NAME, c.LAST_NAME].filter(Boolean).join(" ") || undefined,
      city: d.UF_CRM_1780912425501 || undefined,
      source_code: "bitrix",
      campaign: "Insurance Renewal",
      external_ref: d.ID,
      registration_no: d.UF_CRM_1779687932032 || undefined,
      vehicle_make: "Hyundai",
      model_name: matchedModel?.model || undefined,
      temperature: TEMPERATURE[d.UF_CRM_693276392FCB4] || undefined,
      remarks: note ? note.slice(0, 4000) : undefined,
      created_via: "integration",
      skip_ai_routing: true,
      _row: d.ID,
      _stage_id: d.STAGE_ID,
      _vin: d.UF_CRM_1780554958426 || null,
      _renewalDate: d.UF_CRM_1785842661448 ? d.UF_CRM_1785842661448.slice(0, 10) : null,
    });
  }
  console.log(`Mapped ${rows.length} rows (skipped ${skipped.noContact} with no contact, ${skipped.noPhone} with no phone).`);

  let created = 0;
  let duplicates = 0;
  const errors = [];
  for (let i = 0; i < rows.length; i += 500) {
    const batch = rows.slice(i, i + 500).map(({ _row, _stage_id, _vin, _renewalDate, ...r }) => ({ ...r, _row }));
    const { data, error } = await db.rpc("import_leads", { p_rows: batch });
    if (error) throw error;
    created += data.created;
    duplicates += data.duplicates;
    errors.push(...data.errors);
    console.log(`  batch ${i / 500 + 1}: +${data.created} created, +${data.duplicates} duplicates, ${data.errors.length} errors`);
  }
  console.log(`Imported: ${created} created, ${duplicates} merged as duplicates, ${errors.length} errors.`);
  if (errors.length) console.log("First few errors:", errors.slice(0, 5));

  // Stage correction (service-role direct update, see the service script's
  // note on why leads_before_write allows this) + VIN / insurance_expiry on
  // the vehicle, which create_or_merge_lead's payload doesn't accept.
  console.log("Correcting stage and vehicle insurance_expiry...");
  let stageFixed = 0;
  let vehicleFixed = 0;
  let i = 0;
  await Promise.all(
    Array.from({ length: 10 }, async () => {
      while (i < rows.length) {
        const r = rows[i++];
        const stageName = STAGE_MAP[r._stage_id];
        if (stageName) {
          const stage = stageByName.get(stageName);
          if (stage) {
            const { count } = await db
              .from("leads")
              .update({ stage_id: stage.id, stage_category: STAGE_CATEGORY[stageName] ?? "open" }, { count: "exact" })
              .eq("external_ref", String(r._row))
              .eq("company_id", company.id);
            if (count) stageFixed += count;
          }
        }
        if (r._renewalDate && r.registration_no) {
          // registration_no is normalized (hyphens/spaces stripped) when
          // the vehicle is created, so match through the lead's vehicle_id
          // rather than re-deriving that normalization here.
          // .limit(1) instead of .maybeSingle(): a retried/duplicate run
          // could in principle match more than one row, and this should
          // never hard-crash an otherwise-successful import over it.
          const { data: found } = await db
            .from("leads")
            .select("vehicle_id")
            .eq("external_ref", String(r._row))
            .eq("company_id", company.id)
            .limit(1);
          const vehicle_id = found?.[0]?.vehicle_id;
          if (vehicle_id) {
            const { count } = await db
              .from("vehicles")
              .update({ insurance_expiry: r._renewalDate, vin: r._vin || undefined }, { count: "exact" })
              .eq("id", vehicle_id);
            if (count) vehicleFixed += count;
          }
        }
      }
    })
  );
  console.log(`Stage corrected: ${stageFixed}. Vehicle insurance_expiry/VIN set: ${vehicleFixed}.`);
  console.log("\nDone.");
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
