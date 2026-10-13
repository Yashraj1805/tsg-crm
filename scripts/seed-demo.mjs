// Fills a DEMO Supabase project with realistic sample data for all three
// companies: staff, round-robin pools, a walk-in rule, ~1,000 leads from the
// real source mix, AI call histories, handoffs and some wins.
//
//   1. Run supabase/migrations/*.sql, then supabase/demo/demo_helpers.sql
//   2. .env.local: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DEMO_MODE=1
//   3. node --env-file=.env.local scripts/seed-demo.mjs --yes
//
// Everything here is fake: names, numbers (98xxx / 99xxx ranges), plates.
// Refuses to run without DEMO_MODE=1 and --yes, so it can't hit production by accident.
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { simulatedOutcome } from "../src/lib/ai-simulator.ts";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (process.env.DEMO_MODE !== "1" || !process.argv.includes("--yes")) {
  console.error("Demo seed only: set DEMO_MODE=1 and pass --yes. Never run against production.");
  process.exit(1);
}
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
  process.exit(1);
}
const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

// Deterministic randomness: the same demo every time.
let seed = 20261013;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (a) => a[Math.floor(rand() * a.length)];
const weighted = (pairs) => {
  const total = pairs.reduce((n, [, w]) => n + w, 0);
  let r = rand() * total;
  for (const [v, w] of pairs) if ((r -= w) <= 0) return v;
  return pairs[0][0];
};
const must = (r, what) => {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data;
};

const FIRST = ["Aarav", "Vivaan", "Aditya", "Rohan", "Karan", "Arjun", "Rahul", "Amit", "Sanjay", "Vikram", "Priya", "Neha", "Anjali", "Pooja", "Kavya", "Simran", "Ritu", "Meera", "Harpreet", "Gurpreet", "Mohit", "Deepak", "Nikhil", "Sameer", "Imran", "Farhan", "Ayesha", "Sneha", "Tanvi", "Manoj"];
const LAST = ["Sharma", "Verma", "Gupta", "Singh", "Kapoor", "Malhotra", "Arora", "Bansal", "Chauhan", "Yadav", "Khanna", "Mehta", "Jain", "Aggarwal", "Saxena", "Khan", "Sethi", "Bhatia", "Tiwari", "Mishra"];
const CITIES = ["Delhi", "Delhi", "Delhi", "Gurugram", "Noida", "Faridabad", "Ghaziabad", "Sonipat"];
const ACR_MAKES = [["Maruti Suzuki", "Swift"], ["Maruti Suzuki", "Baleno"], ["Hyundai", "Creta"], ["Honda", "City"], ["Kia", "Seltos"], ["Tata", "Nexon"], ["Mahindra", "XUV700"], ["Toyota", "Innova Crysta"]];

const SOURCE_MIX = [
  ["inbound_call", 34], ["whatsapp", 18], ["google_ads", 12], ["meta_lead_ads", 9], ["chatbot", 4],
  ["web_form", 3], ["walk_in", 5], ["cardekho", 4], ["carwale", 2], ["justdial", 2], ["referral", 3],
  ["event", 2], ["oem_portal", 2],
];
const PLAN = {
  GT: { leads: 520, pipelines: [["new_car", 55], ["used_car", 10], ["finance", 6], ["accessories", 4], ["service", 15], ["insurance", 10]] },
  HH: { leads: 300, pipelines: [["new_car", 45], ["used_car", 10], ["service", 30], ["insurance", 15]] },
  ACR: { leads: 180, pipelines: [["service", 80], ["bodyshop", 15], ["b2b", 5]] },
};
const OUTCOMES = [
  ["no_answer", 26], ["busy", 9], ["switched_off", 5], ["callback_requested", 8], ["interested", 10],
  ["details_shared", 10], ["future_requirement", 5], ["hot_lead", 5], ["appointment_booked", 6],
  ["test_drive_booked", 4], ["wants_human", 2], ["not_interested", 6], ["wrong_number", 4],
];

const usedPhones = new Set();
function phone() {
  for (;;) {
    const p = `9${pick(["8", "9"])}${String(Math.floor(rand() * 1e8)).padStart(8, "0")}`;
    if (!usedPhones.has(p)) return usedPhones.add(p), p;
  }
}
const plate = () => `DL${1 + Math.floor(rand() * 13)}C${pick(["A", "B", "C", "K", "M"])}${pick(["A", "B", "F", "J", "W"])}${String(1000 + Math.floor(rand() * 9000))}`;

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

// ---------------------------------------------------------------------
async function main() {
  const helper = await db.rpc("demo_backdate_leads", { p_days: 0 });
  if (helper.error) {
    console.error("Run supabase/demo/demo_helpers.sql on this project first.", helper.error.message);
    process.exit(1);
  }

  const companies = must(await db.from("companies").select("id, code"), "companies");
  const byCode = Object.fromEntries(companies.map((c) => [c.code, c]));
  const branches = must(await db.from("branches").select("id, company_id, name, kind"), "branches");
  const pipelines = must(await db.from("pipelines").select("id, company_id, kind, name, default_ai_agent_id"), "pipelines");
  const stages = must(await db.from("stages").select("id, pipeline_id, name, category"), "stages");
  const reasons = must(await db.from("stage_reasons").select("id, stage_id, label"), "reasons");
  const models = must(await db.from("vehicle_models").select("company_id, model"), "models");
  const agents = must(await db.from("ai_agents").select("id, provider"), "ai agents");

  // ---- Staff -------------------------------------------------------
  const password = `Demo-${randomBytes(6).toString("base64url")}`;
  const people = [];
  const branchOf = (code, kind) => branches.find((b) => b.company_id === byCode[code].id && b.kind === kind)?.id ?? null;
  const roster = [{ u: "tsg.admin", n: "TSG Group Admin", role: "group_admin", code: null }];
  for (const code of ["GT", "HH", "ACR"]) {
    const c = code.toLowerCase();
    roster.push(
      { u: `${c}.admin`, n: `${code} Company Admin`, role: "company_admin", code },
      { u: `${c}.tl`, n: `${pick(FIRST)} ${pick(LAST)} (${code} TL)`, role: "team_lead", code },
      { u: `${c}.cre1`, n: `${pick(FIRST)} ${pick(LAST)}`, role: "telecaller", code, mgr: `${c}.tl` },
      { u: `${c}.cre2`, n: `${pick(FIRST)} ${pick(LAST)}`, role: "telecaller", code, mgr: `${c}.tl` },
      { u: `${c}.sa`, n: `${pick(FIRST)} ${pick(LAST)}`, role: "service_advisor", code, branch: branchOf(code, "workshop") }
    );
    if (code !== "ACR") {
      roster.push(
        { u: `${c}.sm`, n: `${pick(FIRST)} ${pick(LAST)} (${code} SM)`, role: "sales_manager", code },
        { u: `${c}.sc1`, n: `${pick(FIRST)} ${pick(LAST)}`, role: "sales_consultant", code, branch: branchOf(code, "showroom"), mgr: `${c}.tl` },
        { u: `${c}.sc2`, n: `${pick(FIRST)} ${pick(LAST)}`, role: "sales_consultant", code, branch: branchOf(code, "showroom"), mgr: `${c}.tl` }
      );
    }
  }
  const idByUser = {};
  for (const r of roster) {
    const email = `${r.u}@demo.tsg-crm.example`;
    const existing = must(await db.from("profiles").select("id").eq("username", r.u).maybeSingle(), "profile lookup");
    let id = existing?.id;
    if (!id) {
      const created = await db.auth.admin.createUser({ email, password, email_confirm: true });
      if (created.error) throw new Error(`create ${r.u}: ${created.error.message}`);
      id = created.data.user.id;
      must(
        await db.from("profiles").insert({
          id, username: r.u, full_name: r.n, email, role: r.role,
          company_id: r.code ? byCode[r.code].id : null, branch_id: r.branch ?? null,
          manager_id: r.mgr ? idByUser[r.mgr] : null,
        }),
        `profile ${r.u}`
      );
    } else {
      must(await db.auth.admin.updateUserById(id, { password }), `password ${r.u}`);
    }
    idByUser[r.u] = id;
    people.push({ ...r, id });
  }
  console.log(`Staff: ${people.length}`);

  // ---- Pools and a rule ---------------------------------------------
  for (const code of ["GT", "HH", "ACR"]) {
    const c = code.toLowerCase();
    const cid = byCode[code].id;
    for (const p of pipelines.filter((x) => x.company_id === cid)) {
      const members =
        p.kind === "new_car" || p.kind === "used_car" ? [`${c}.cre1`, `${c}.cre2`, `${c}.sc1`, `${c}.sc2`]
        : p.kind === "service" || p.kind === "bodyshop" ? [`${c}.sa`, `${c}.cre1`]
        : [`${c}.cre1`, `${c}.cre2`];
      const name = `${p.name} team`;
      let poolRow = must(await db.from("assignment_pools").select("id").eq("company_id", cid).eq("name", name).maybeSingle(), "pool");
      if (!poolRow) poolRow = must(await db.from("assignment_pools").insert({ company_id: cid, pipeline_id: p.id, name }).select("id").single(), "pool insert");
      const rows = members.filter((u) => idByUser[u]).map((u) => ({ pool_id: poolRow.id, profile_id: idByUser[u] }));
      must(await db.from("pool_members").upsert(rows, { onConflict: "pool_id,profile_id" }), "pool members");
    }
    if (code !== "ACR") {
      const floor = must(await db.from("assignment_pools").select("id").eq("company_id", cid).eq("name", "New Car Sales team").single(), "floor pool");
      const exists = must(await db.from("automation_rules").select("id").eq("company_id", cid).eq("name", "Walk-ins go straight to the floor").maybeSingle(), "rule");
      if (!exists) {
        must(await db.from("automation_rules").insert({
          company_id: cid,
          name: "Walk-ins go straight to the floor",
          trigger: "lead_created",
          conditions: { source_codes: ["walk_in"] },
          actions: [
            { type: "assign_pool", pool_id: floor.id },
            { type: "set_temperature", value: "hot" },
            { type: "create_task", title: "Greet and qualify the walk-in", kind: "visit", due_minutes: 10 },
          ],
        }), "rule insert");
      }
    }
  }
  console.log("Pools and rules: done");

  // ---- Knowledge base (SAMPLE figures, clearly marked) ----------------
  // Illustrative numbers so the chatbot demo can quote something. They are
  // not TSG's prices: replace them with the current price list before any
  // customer sees the bot.
  const SAMPLE = "Sample figure for the demo; replace with the current price list.";
  const allModels = must(await db.from("vehicle_models").select("id, company_id, model"), "models");
  const priceSamples = {
    GT: { Glanza: 700000, "Urban Cruiser Hyryder": 1150000, "Innova Hycross": 1950000, Fortuner: 3400000 },
    HH: { "Grand i10 Nios": 600000, Venue: 800000, Creta: 1100000, Verna: 1100000, Alcazar: 1500000 },
  };
  for (const code of ["GT", "HH", "ACR"]) {
    const cid = byCode[code].id;
    // Seed a company's knowledge base only once.
    const already = must(await db.from("knowledge_items").select("id").eq("company_id", cid).limit(1), "kb check");
    if (already.length) continue;
    const items = [];
    for (const [model, ex] of Object.entries(priceSamples[code] ?? {})) {
      const m = allModels.find((x) => x.company_id === cid && x.model === model);
      if (m) items.push({ company_id: cid, kind: "price", title: `${model} (sample)`, body: SAMPLE, model_id: m.id, data: { ex_showroom: ex, on_road: Math.round(ex * 1.17) } });
    }
    if (code !== "ACR") {
      items.push(
        { company_id: cid, kind: "offer", title: "Festive offer (sample)", body: "Free accessories kit and extended warranty on selected models. Valid till Diwali.", data: {} },
        { company_id: cid, kind: "finance", title: "Car loans (sample)", body: "Tie-ups with leading banks; up to 90% on-road funding, tenure up to 7 years.", data: {} },
        { company_id: cid, kind: "guardrail", title: "No discounts", body: "Never offer or confirm a discount or a delivery date. Hand over to a sales consultant.", data: {} }
      );
    }
    items.push(
      { company_id: cid, kind: "service", title: "Periodic service (sample)", body: "Free pickup & drop within 10 km. Most periodic services are ready the same day.", data: {} },
      { company_id: cid, kind: "insurance", title: "Insurance renewal (sample)", body: "Renewal with preferred insurers, cashless claims at our workshops.", data: {} },
      { company_id: cid, kind: "faq", title: "Timings", body: "Showrooms and workshops are open 9:30 am to 7 pm, all days.", data: {} }
    );
    must(await db.from("knowledge_items").insert(items), "kb insert");
  }
  console.log("Knowledge base (sample): done");

  // Autopilot on, full TRAI window, so the scheduled job has something to do.
  must(
    await db.from("ai_settings").update({ autopilot_enabled: true, calling_start: "09:00", calling_end: "21:00" }).neq("round_size", 0),
    "ai settings"
  );

  // ---- Leads ---------------------------------------------------------
  let made = 0;
  for (const [code, plan] of Object.entries(PLAN)) {
    const cid = byCode[code].id;
    const companyModels = models.filter((m) => m.company_id === cid).map((m) => m.model);
    const rows = [];
    for (let i = 0; i < plan.leads; i++) {
      const kind = weighted(plan.pipelines);
      // ~5% repeat enquiries from someone already in the list.
      const repeat = rows.length > 20 && rand() < 0.05 ? pick(rows) : null;
      const row = repeat
        ? { ...repeat, source_code: weighted(SOURCE_MIX), _row: i + 2 }
        : {
            _row: i + 2, company_code: code, pipeline_kind: kind, phone: phone(),
            name: `${pick(FIRST)} ${pick(LAST)}`, city: pick(CITIES),
            source_code: kind === "service" && rand() < 0.4 ? "service_due" : kind === "insurance" ? (rand() < 0.6 ? "insurance_renewal" : "inbound_call") : weighted(SOURCE_MIX),
          };
      if (!repeat) {
        if (kind === "new_car" && companyModels.length) row.model_name = pick(companyModels);
        if (["service", "insurance", "bodyshop", "used_car"].includes(kind)) {
          row.registration_no = plate();
          const [make, model] = code === "ACR" ? pick(ACR_MAKES) : [code === "GT" ? "Toyota" : "Hyundai", pick(companyModels)];
          row.vehicle_make = make;
          row.vehicle_model = model;
        }
      }
      rows.push(row);
    }
    for (let i = 0; i < rows.length; i += 500) {
      const r = must(await db.rpc("import_leads", { p_rows: rows.slice(i, i + 500) }), "import");
      made += r.created;
      if (r.errors.length) console.warn(`${code}: ${r.errors.length} rows failed, first: ${r.errors[0].error}`);
    }
  }
  console.log(`Leads: ${made}`);

  // ---- AI calls ------------------------------------------------------
  const providerOf = Object.fromEntries(agents.map((a) => [a.id, a.provider]));
  const aiLeads = must(
    await db.from("leads").select("id, ai_agent_id, interest_model_id, customer:customers(full_name)").neq("handler", "human").eq("stage_category", "open").limit(5000),
    "ai leads"
  );
  let calls = 0;
  await pool(aiLeads, 8, async (l) => {
    const n = 1 + Math.floor(rand() * 4);
    for (let k = 0; k < n; k++) {
      const code = weighted(OUTCOMES);
      const res = must(
        await db.rpc("apply_call_outcome", {
          p_lead: l.id,
          p_provider: providerOf[l.ai_agent_id] ?? "internal",
          p_ai_agent: l.ai_agent_id,
          p: simulatedOutcome(code, { model: null, name: l.customer?.full_name ?? null }),
        }),
        "outcome"
      );
      calls++;
      if (res.handoff || res.stage === "Lost" || res.stage === "Junk") break;
    }
  });
  console.log(`AI calls: ${calls}`);

  // ---- People close some of the handed-over leads ----------------------
  const handed = must(await db.from("leads").select("id, pipeline_id, owner_id, company_id, customer_id").eq("needs_human", true).eq("stage_category", "open").limit(2000), "handoffs");
  const wonStage = (pid) => stages.find((s) => s.pipeline_id === pid && s.category === "won");
  let won = 0;
  for (const l of handed) {
    if (rand() > 0.35 || !l.owner_id) continue;
    const st = wonStage(l.pipeline_id);
    if (!st) continue;
    const reason = reasons.find((r) => r.stage_id === st.id);
    must(await db.from("leads").update({ stage_id: st.id, stage_reason_id: reason?.id ?? null }).eq("id", l.id), "win");
    must(await db.from("activities").insert({
      lead_id: l.id, customer_id: l.customer_id, company_id: l.company_id, kind: "stage_change",
      actor_type: "human", actor_id: l.owner_id, body: `Moved to ${st.name}`,
    }), "win activity");
    won++;
  }
  console.log(`Won by people: ${won}`);

  const shifted = must(await db.rpc("demo_backdate_leads", { p_days: 30 }), "backdate");
  console.log(`Spread ${shifted} leads over the last 30 days`);

  console.log("\nDemo logins (password for all):", password);
  for (const p of people) console.log(`  ${p.u.padEnd(12)} ${p.role}${p.code ? ` · ${p.code}` : ""}`);
  console.log("\nDrop the demo helper when done: drop function demo_backdate_leads(int);");
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
