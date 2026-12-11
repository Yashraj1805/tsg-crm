// Database behaviour tests: run with `npm run test:db`.
// Real migrations, real Postgres (PGlite), real RLS.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createDb, as, makeUser } from "./db-harness.mjs";

let db;
const u = {};

const one = async (tx, sql, params = []) => (await tx.query(sql, params)).rows[0];
const all = async (tx, sql, params = []) => (await tx.query(sql, params)).rows;
const lead = (payload) => (tx) =>
  one(tx, `select create_or_merge_lead($1::jsonb) r`, [JSON.stringify(payload)]).then((x) => x.r);
const outcome = (leadId, code, extra = {}) => (tx) =>
  one(tx, `select apply_call_outcome($1, 'rootle', (select id from ai_agents where name = 'Rootle AI Caller'), $2::jsonb) r`,
    [leadId, JSON.stringify({ code, ...extra })]).then((x) => x.r);

const openSalesDemo = (db, who) => as(db, who, (tx) =>
  one(tx, "select create_demo_sales_workspace() id").then((row) => row.id));

before(async () => {
  db = await createDb();
  u.groupAdmin = await makeUser(db, { role: "group_admin", company: null, name: "TSG Admin" });
  u.gtAdmin = await makeUser(db, { role: "company_admin", company: "GT" });
  u.gtLead = await makeUser(db, { role: "team_lead", company: "GT" });
  u.gtTele1 = await makeUser(db, { role: "telecaller", company: "GT", manager: u.gtLead });
  u.gtTele2 = await makeUser(db, { role: "telecaller", company: "GT" });
  u.gtSc = await makeUser(db, { role: "sales_consultant", company: "GT", branch: "Dwarka Showroom" });
  u.gtMgrDwarka = await makeUser(db, { role: "sales_manager", company: "GT", branch: "Dwarka Showroom" });
  u.hhTele = await makeUser(db, { role: "telecaller", company: "HH" });
  u.acrTele = await makeUser(db, { role: "telecaller", company: "ACR" });
  u.gtViewer = await makeUser(db, { role: "viewer", company: "GT" });

  // GT new-car handoffs go round-robin to the two telecallers.
  await db.query(`insert into assignment_pools (company_id, pipeline_id, name)
    select c.id, p.id, 'GT new car' from companies c join pipelines p on p.company_id = c.id
    where c.code = 'GT' and p.kind = 'new_car'`);
  await db.query(`insert into pool_members (pool_id, profile_id)
    select id, unnest(array[$1::uuid, $2::uuid]) from assignment_pools where name = 'GT new car'`,
    [u.gtTele1, u.gtTele2]);
});

test("the Sales demo seeds once and supports linked accounts, contacts and deals", async () => {
  const workspace = await openSalesDemo(db, u.acrTele);
  assert.equal(await openSalesDemo(db, u.acrTele), workspace);
  await as(db, u.acrTele, async (tx) => {
    assert.equal((await all(tx, "select id from demo_sales_deals")).length, 2);
    const account = await one(tx, `insert into demo_sales_accounts (workspace_id, name)
      values ($1, 'Sample Account') returning id`, [workspace]);
    const contact = await one(tx, `insert into demo_sales_contacts (workspace_id, account_id, name)
      values ($1, $2, 'Sample Contact') returning id`, [workspace, account.id]);
    const deal = await one(tx, `insert into demo_sales_deals (workspace_id, account_id, contact_id, title, amount)
      values ($1, $2, $3, 'Sample Deal', 1250) returning id, stage`, [workspace, account.id, contact.id]);
    assert.equal(deal.stage, "new");
    const updated = await one(tx, "update demo_sales_deals set stage = 'won' where id = $1 returning stage", [deal.id]);
    assert.equal(updated.stage, "won");
  });
});

test("a CRM administrator cannot read or link records from another user's demo workspace", async () => {
  const workspace = await openSalesDemo(db, u.acrTele);
  const other = await openSalesDemo(db, u.groupAdmin);
  const foreignAccount = await one(db, "select id from demo_sales_accounts where workspace_id = $1", [workspace]);
  assert.notEqual(workspace, other);
  await as(db, u.groupAdmin, async (tx) => {
    assert.deepEqual(await all(tx, "select id from demo_sales_workspaces"), [{ id: other }]);
    for (const name of ["accounts", "contacts", "deals"]) {
      assert.deepEqual(await all(tx, `select id from demo_sales_${name} where workspace_id = $1`, [workspace]), []);
    }
    assert.deepEqual(await all(tx, "update demo_sales_accounts set name = 'Changed' where id = $1 returning id", [foreignAccount.id]), []);
  });
  await assert.rejects(as(db, u.groupAdmin, (tx) => tx.query(
    "insert into demo_sales_accounts (workspace_id, name) values ($1, 'Cross-workspace')", [workspace]
  )), { code: "42501" });
  await assert.rejects(as(db, u.groupAdmin, (tx) => tx.query(
    "insert into demo_sales_deals (workspace_id, account_id, title) values ($1, $2, 'Cross-workspace')",
    [other, foreignAccount.id]
  )), { code: "23503" });
  await assert.rejects(openSalesDemo(db, "anon"), { code: "42501" });
});

test("demo deals support fictional owners, notes, and a dated follow-up with isolated activity", async () => {
  const workspace = await openSalesDemo(db, u.acrTele);
  const other = await openSalesDemo(db, u.gtTele1);
  const { deal, task, note } = await as(db, u.acrTele, async (tx) => {
    const row = await one(tx, "select id from demo_sales_deals where workspace_id = $1 and title = 'Client portal rollout'", [workspace]);
    const owner = await one(tx, "update demo_sales_deals set owner_key = 'sam' where id = $1 returning owner_key", [row.id]);
    assert.equal(owner.owner_key, "sam");
    const note = await one(tx, `insert into demo_sales_deal_activity (workspace_id, deal_id, kind, body)
      values ($1, $2, 'note', 'Fictional contact asked for a revised proposal') returning id, created_at`, [workspace, row.id]);
    const task = await one(tx, `insert into demo_sales_deal_activity (workspace_id, deal_id, kind, body, due_on)
      values ($1, $2, 'task', 'Review the dummy proposal', '2026-12-22') returning id, due_on::text`, [workspace, row.id]);
    assert.equal(task.due_on, "2026-12-22");
    assert.ok(note.created_at);
    assert.deepEqual(await all(tx, "update demo_sales_deal_activity set completed_at = now() where id = $1 returning id", [note.id]), []);
    const completed = await one(tx, "update demo_sales_deal_activity set completed_at = now() where id = $1 returning completed_at", [task.id]);
    assert.ok(completed.completed_at);
    assert.deepEqual(await all(tx, "update demo_sales_deal_activity set completed_at = now() where id = $1 returning id", [task.id]), []);
    return { deal: row, task, note };
  });
  await as(db, u.acrTele, async (tx) => {
    assert.deepEqual((await all(tx, "select id from demo_sales_deal_activity where deal_id = $1 order by id", [deal.id])).map((row) => row.id).sort(), [note.id, task.id].sort());
  });
  await as(db, u.gtTele1, async (tx) => {
    assert.deepEqual(await all(tx, "select id from demo_sales_deal_activity where deal_id = $1", [deal.id]), []);
  });
  await assert.rejects(as(db, u.gtTele1, (tx) => tx.query(
    "insert into demo_sales_deal_activity (workspace_id, deal_id, kind, body) values ($1, $2, 'note', 'Invalid linked deal')",
    [other, deal.id]
  )), { code: "23503" });
  await assert.rejects(as(db, u.acrTele, (tx) => tx.query(
    "update demo_sales_deals set owner_key = 'real-staff-id' where id = $1", [deal.id]
  )), { code: "23514" });
});

test("the Sales dashboard reports only workspace deal values and overdue open tasks", async () => {
  const who = await makeUser(db, { role: "viewer", company: "ACR", name: "Dashboard example" });
  const workspace = await openSalesDemo(db, who);
  const readDashboard = (viewer) => as(db, viewer, (tx) =>
    one(tx, "select demo_sales_dashboard($1, '2026-12-05') r", [workspace]).then((row) => row.r));

  await as(db, who, async (tx) => {
    const account = await one(tx, "select id from demo_sales_accounts where workspace_id = $1", [workspace]);
    const deal = await one(tx, `insert into demo_sales_deals (workspace_id, account_id, title, stage, amount, currency)
      values ($1, $2, 'Qualified example in dollars', 'qualified', 800.25, 'USD') returning id`, [workspace, account.id]);
    await tx.query(`insert into demo_sales_deals (workspace_id, account_id, title, stage, amount, currency, lost_reason)
      values ($1, $2, 'Won example', 'won', 12000, 'INR', null),
        ($1, $2, 'Lost without value', 'lost', null, 'INR', 'Budget changed'),
        ($1, $2, 'Another qualified example', 'qualified', 500, 'INR', null)`, [workspace, account.id]);
    await tx.query(`insert into demo_sales_deal_activity (workspace_id, deal_id, kind, body, due_on)
      values ($1, $2, 'note', 'Not a follow-up', null),
        ($1, $2, 'task', 'Due today', '2026-12-05'),
        ($1, $2, 'task', 'Upcoming', '2026-12-06')`, [workspace, deal.id]);
    const completed = await one(tx, `insert into demo_sales_deal_activity (workspace_id, deal_id, kind, body, due_on)
      values ($1, $2, 'task', 'Previously completed', '2026-12-01') returning id`, [workspace, deal.id]);
    await tx.query("update demo_sales_deal_activity set completed_at = now() where id = $1", [completed.id]);
    await tx.query(`insert into demo_sales_deal_activity (workspace_id, deal_id, kind, body, due_on)
      select $1, $2, 'task', 'Overdue ' || d, make_date(2026, 11, d) from generate_series(1, 6) d`, [workspace, deal.id]);
  });

  const dashboard = await readDashboard(who);
  assert.deepEqual(dashboard.stage_values, [
    { stage: "lost", currency: "INR", deal_count: 1, total_amount: null },
    { stage: "proposal", currency: "INR", deal_count: 1, total_amount: 42000 },
    { stage: "qualified", currency: "INR", deal_count: 2, total_amount: 85500 },
    { stage: "qualified", currency: "USD", deal_count: 1, total_amount: 800.25 },
    { stage: "won", currency: "INR", deal_count: 1, total_amount: 12000 },
  ]);
  assert.equal(dashboard.overdue_count, 6);
  assert.deepEqual(dashboard.overdue_tasks.map((task) => task.body), ["Overdue 1", "Overdue 2", "Overdue 3", "Overdue 4", "Overdue 5"]);
  const first = dashboard.overdue_tasks[0];
  await as(db, who, (tx) => tx.query("update demo_sales_deal_activity set completed_at = now() where id = $1", [first.id]));
  assert.equal((await readDashboard(who)).overdue_count, 5);
  assert.equal(await readDashboard(u.groupAdmin), null);
  await assert.rejects(readDashboard("anon"), { code: "42501" });
});

test("qualified demo enquiries convert once with immutable provenance and isolated linked records", async () => {
  const who = await makeUser(db, { role: "viewer", company: "GT" });
  const other = await makeUser(db, { role: "group_admin", company: null });
  const workspace = await openSalesDemo(db, who);
  const otherWorkspace = await openSalesDemo(db, other);
  const seed = (user) => as(db, user, (tx) => tx.query("select seed_demo_sales_enquiries()"));
  const convert = (user, enquiry) => as(db, user, (tx) =>
    one(tx, "select convert_demo_sales_enquiry($1) id", [enquiry]).then((row) => row.id));
  await seed(who);
  await seed(who);
  await seed(other);
  const before = await as(db, who, (tx) => all(tx,
    "select id, example_key, source, enquired_at, recorded_at, contact_id from demo_sales_enquiries order by example_key"));
  assert.equal(before.length, 2);
  assert.equal(before[0].source, "Fictional website enquiry");
  assert.ok(before[0].enquired_at < before[0].recorded_at);
  assert.equal(before[1].enquired_at, null);
  assert.deepEqual(await as(db, other, (tx) => all(tx, "select id from demo_sales_enquiries where workspace_id = $1", [workspace])), []);
  await assert.rejects(convert(other, before[0].id), { code: "42501" });
  await assert.rejects(convert("anon", before[0].id), { code: "42501" });
  await assert.rejects(as(db, who, (tx) => tx.query("update demo_sales_enquiries set source = 'Changed'")), { code: "42501" });

  const first = await convert(who, before[0].id);
  assert.equal(await convert(who, before[0].id), first);
  const second = await convert(who, before[1].id);
  assert.notEqual(first, second);
  await as(db, who, async (tx) => {
    const deals = await all(tx, `select id, workspace_id, account_id, contact_id, stage from demo_sales_deals
      where id = any(array[$1::uuid, $2::uuid])`, [first, second]);
    const business = deals.find((deal) => deal.id === first);
    const individual = deals.find((deal) => deal.id === second);
    assert.ok(business.account_id);
    assert.equal(individual.account_id, null);
    assert.ok(deals.every((deal) => deal.stage === "qualified" && deal.workspace_id === workspace));
    assert.equal(business.contact_id, before[0].contact_id);
    assert.equal(individual.contact_id, before[1].contact_id);
    assert.equal((await one(tx, "select count(*)::int n from demo_sales_deals")).n, 4);

    const origin = await one(tx, "select source, enquired_at, recorded_at, deal_id, converted_at from demo_sales_enquiries where id = $1", [before[0].id]);
    assert.equal(origin.source, before[0].source);
    assert.deepEqual(origin.enquired_at, before[0].enquired_at);
    assert.deepEqual(origin.recorded_at, before[0].recorded_at);
    assert.equal(origin.deal_id, first);
    assert.ok(origin.converted_at);

    const task = await one(tx, `insert into demo_sales_deal_activity (workspace_id, deal_id, kind, body, due_on)
      values ($1, $2, 'task', 'Prepare fictional proposal', '2026-12-11') returning id`, [workspace, first]);
    await tx.query("update demo_sales_deal_activity set completed_at = now() where id = $1", [task.id]);
    assert.ok((await one(tx, "select completed_at from demo_sales_deal_activity where deal_id = $1 and id = $2", [first, task.id])).completed_at);
  });
  await assert.rejects(as(db, other, (tx) => tx.query(
    "insert into demo_sales_deals (workspace_id, contact_id, title) values ($1, $2, 'Invalid cross-workspace individual')",
    [otherWorkspace, before[1].contact_id]
  )), { code: "23503" });
});

test("private deal views share filters and use bounded keyset pages", async () => {
  const who = await makeUser(db, { role: "viewer", company: "GT" });
  const other = await makeUser(db, { role: "group_admin", company: null });
  const workspace = await openSalesDemo(db, who);
  const otherWorkspace = await openSalesDemo(db, other);
  const save = (user, scope, name) => as(db, user, (tx) => one(tx, `insert into demo_sales_saved_views
    (workspace_id, name, layout, stage, owner_filter, follow_up)
    values ($1, $2, 'list', 'qualified', 'sam', 'overdue') returning id`, [scope, name]));
  const view = await save(who, workspace, "Needs action");
  await assert.rejects(save(who, workspace, " needs action "), { code: "23505" });
  await assert.rejects(save(other, workspace, "Cross-workspace"), { code: "42501" });
  await save(other, otherWorkspace, "Needs action");

  const targets = await as(db, who, async (tx) => {
    const account = await one(tx, "select id from demo_sales_accounts where workspace_id = $1", [workspace]);
    const first = await one(tx, `insert into demo_sales_deals (workspace_id, account_id, title, stage, owner_key)
      values ($1, $2, 'Shared title', 'qualified', 'sam') returning id`, [workspace, account.id]);
    const second = await one(tx, `insert into demo_sales_deals (workspace_id, account_id, title, stage, owner_key)
      values ($1, $2, 'Shared title', 'qualified', 'sam') returning id`, [workspace, account.id]);
    const ids = [first.id, second.id].sort();
    for (const id of ids) {
      await tx.query(`insert into demo_sales_deal_activity (workspace_id, deal_id, kind, body, due_on)
        values ($1, $2, 'task', 'Overdue example', '2026-12-09'), ($1, $2, 'task', 'Upcoming example', '2026-12-12')`, [workspace, id]);
    }
    return { account, ids };
  });

  const read = (actor, { cursor = null, search = "northstar", followUp = "overdue", limit = 1 } = {}) =>
    as(db, actor, (tx) => all(tx, `select id, next_follow_up::text from
      demo_sales_deal_page($1, '2026-12-11', $2, 'qualified', 'sam', $3, $4, $5)`,
      [workspace, search, followUp, cursor, limit]));
  assert.deepEqual(await read(who), [{ id: targets.ids[0], next_follow_up: "2026-12-09" }]);
  assert.deepEqual(await read(who, { cursor: targets.ids[0] }), [{ id: targets.ids[1], next_follow_up: "2026-12-09" }]);
  assert.deepEqual(await read(other), []);
  assert.deepEqual(await read(who, { search: "%" }), []);
  assert.deepEqual(await read(who, { followUp: "scheduled" }), []);

  await as(db, who, (tx) => tx.query(`update demo_sales_deal_activity set completed_at = now()
    where deal_id = $1 and due_on = '2026-12-09'`, [targets.ids[0]]));
  assert.deepEqual(await read(who, { followUp: "scheduled" }), [{ id: targets.ids[0], next_follow_up: "2026-12-12" }]);
  const count = await as(db, who, (tx) => one(tx, `select deal_count::int from demo_sales_account_deal_counts($1)
    where account_id = $2`, [workspace, targets.account.id]));
  assert.equal(count.deal_count, 4);
  await as(db, who, (tx) => tx.query(`insert into demo_sales_deals (workspace_id, account_id, title, stage, owner_key)
    select $1, $2, 'Bounded row ' || i, 'qualified', 'sam' from generate_series(1, 32) i`, [workspace, targets.account.id]));
  assert.equal((await read(who, { followUp: null, limit: 1000 })).length, 26);

  assert.deepEqual(await as(db, other, (tx) => all(tx, "delete from demo_sales_saved_views where id = $1 returning id", [view.id])), []);
  assert.deepEqual(await as(db, who, (tx) => all(tx, "delete from demo_sales_saved_views where id = $1 returning id", [view.id])), [view]);
});

test("custom demo pipelines isolate stages and require a reason for every new Lost deal", async () => {
  const who = await makeUser(db, { role: "viewer", company: "GT" });
  const other = await makeUser(db, { role: "group_admin", company: null });
  const workspace = await openSalesDemo(db, who);
  const otherWorkspace = await openSalesDemo(db, other);

  const { pipeline, open, lost, account } = await as(db, who, async (tx) => {
    const pipeline = await one(tx, "insert into demo_sales_pipelines (workspace_id,name) values ($1,'Partner Sales') returning id", [workspace]);
    const open = await one(tx, `insert into demo_sales_pipeline_stages (workspace_id,pipeline_id,name,outcome,position)
      values ($1,$2,'Discovery','new',1) returning id`, [workspace, pipeline.id]);
    const lost = await one(tx, `insert into demo_sales_pipeline_stages (workspace_id,pipeline_id,name,outcome,position)
      values ($1,$2,'Declined','lost',2) returning id`, [workspace, pipeline.id]);
    const account = await one(tx, "select id from demo_sales_accounts where workspace_id = $1", [workspace]);
    return { pipeline, open, lost, account };
  });
  assert.deepEqual(await as(db, other, (tx) => all(tx, "select id from demo_sales_pipelines where id = $1", [pipeline.id])), []);
  await assert.rejects(as(db, other, (tx) => tx.query(
    "insert into demo_sales_pipeline_stages (workspace_id,pipeline_id,name,outcome) values ($1,$2,'Invalid','new')",
    [otherWorkspace, pipeline.id])), { code: "23503" });

  const deal = await as(db, who, (tx) => one(tx, `insert into demo_sales_deals
    (workspace_id,account_id,title,stage,pipeline_id,pipeline_stage_id) values ($1,$2,'Demo partnership','new',$3,$4) returning id`,
    [workspace, account.id, pipeline.id, open.id]));
  const rejectLost = { code: "23514", constraint: "demo_sales_deal_lost_reason_required" };
  await assert.rejects(as(db, who, (tx) => tx.query(
    "update demo_sales_deals set stage='lost', pipeline_stage_id=$2, lost_reason=$3 where id=$1",
    [deal.id, lost.id, " \t\n "])), rejectLost);
  await assert.rejects(as(db, who, (tx) => tx.query(
    "insert into demo_sales_deals (workspace_id,account_id,title,stage) values ($1,$2,'Legacy Lost','lost')",
    [workspace, account.id])), rejectLost);
  await assert.rejects(as(db, who, (tx) => tx.query(
    "update demo_sales_deals set pipeline_stage_id=$2 where id=$1", [deal.id, lost.id])), { code: "23503" });

  const closed = await as(db, who, (tx) => one(tx, `update demo_sales_deals
    set stage='lost', pipeline_stage_id=$2, lost_reason=' Budget moved '
    where id=$1 returning lost_reason`, [deal.id, lost.id]));
  assert.equal(closed.lost_reason, "Budget moved");
  const page = (scope, stageId) => as(db, who, (tx) => all(tx, `select id,lost_reason from
    demo_sales_pipeline_deal_page($1,$2,$3,'2026-12-11','',null,null,null,null,26)`,
    [workspace, scope, stageId]));
  assert.deepEqual(await page(pipeline.id, lost.id), [{ id: deal.id, lost_reason: "Budget moved" }]);
  assert.ok((await page(null, null)).every((row) => row.id !== deal.id));
  await assert.rejects(as(db, who, (tx) => tx.query("update demo_sales_deals set lost_reason=null where id=$1", [deal.id])), rejectLost);
  const reopened = await as(db, who, (tx) => one(tx, `update demo_sales_deals
    set stage='new',pipeline_stage_id=$2 where id=$1 returning lost_reason`, [deal.id, open.id]));
  assert.equal(reopened.lost_reason, null);
});

test("a new lead is numbered per company and month, and goes to the AI first", async () => {
  const r = await as(db, "service", lead({ company_code: "GT", pipeline_kind: "new_car", phone: "98100 00001", name: "Asha", source_code: "meta_lead_ads", model_name: "Fortuner" }));
  assert.equal(r.duplicate, false);
  assert.match(r.lead_no, /^GT-\d{4}-000001$/);
  const l = await one(db, `select l.*, s.name stage, m.model from leads l join stages s on s.id = l.stage_id
    left join vehicle_models m on m.id = l.interest_model_id where l.id = $1`, [r.lead_id]);
  assert.equal(l.stage, "New");
  assert.equal(l.handler, "ai_caller");
  assert.equal(l.owner_id, null);
  assert.equal(l.model, "Fortuner");
  assert.ok(new Date(l.next_followup_at) <= new Date(), "AI should call straight away");
  const c = await one(db, `select phone from customers where id = $1`, [l.customer_id]);
  assert.equal(c.phone, "+919810000001");
  const s = await one(db, `select sum(created) created, sum(created_by_ai) ai from lead_daily_stats`);
  assert.equal(Number(s.created), 1);
  assert.equal(Number(s.ai), 1);
});

test("a repeat enquiry is merged, not duplicated; other companies share the customer", async () => {
  const again = await as(db, "service", lead({ company_code: "GT", pipeline_kind: "new_car", phone: "+91-9810000001", source_code: "google_ads" }));
  assert.equal(again.duplicate, true);
  const l = await one(db, `select enquiry_count, customer_id from leads where id = $1`, [again.lead_id]);
  assert.equal(l.enquiry_count, 2);

  const hh = await as(db, "service", lead({ company_code: "HH", pipeline_kind: "service", phone: "09810000001", registration_no: "dl 3c ab 1234" }));
  assert.equal(hh.duplicate, false);
  const h = await one(db, `select customer_id, vehicle_id from leads where id = $1`, [hh.lead_id]);
  assert.equal(h.customer_id, l.customer_id, "one customer across the group");
  const v = await one(db, `select registration_no from vehicles where id = $1`, [h.vehicle_id]);
  assert.equal(v.registration_no, "DL3CAB1234");
});

test("unreachable attempts retry, then close the lead as Lost / No response", async () => {
  const r = await as(db, "service", lead({ company_code: "GT", pipeline_kind: "new_car", phone: "9810000002" }));
  for (let i = 1; i <= 5; i++) {
    const o = await as(db, "service", outcome(r.lead_id, "no_answer"));
    assert.equal(o.stage, "Not Reachable");
  }
  const mid = await one(db, `select attempts, next_followup_at from leads where id = $1`, [r.lead_id]);
  assert.equal(mid.attempts, 5);
  assert.ok(new Date(mid.next_followup_at) > new Date(), "retry is scheduled");

  const last = await as(db, "service", outcome(r.lead_id, "busy"));
  assert.equal(last.exhausted, true);
  const l = await one(db, `select stage_category, sr.label reason, next_followup_at from leads l
    left join stage_reasons sr on sr.id = l.stage_reason_id where l.id = $1`, [r.lead_id]);
  assert.equal(l.stage_category, "lost");
  assert.equal(l.reason, "No response");
  assert.equal(l.next_followup_at, null);
  const s = await one(db, `select sum(lost) lost from lead_daily_stats`);
  assert.equal(Number(s.lost), 1);
});

test("a test drive booked by the AI hands the lead to a person, round-robin", async () => {
  const a = await as(db, "service", lead({ company_code: "GT", pipeline_kind: "new_car", phone: "9810000003" }));
  const b = await as(db, "service", lead({ company_code: "GT", pipeline_kind: "new_car", phone: "9810000004" }));
  const oa = await as(db, "service", outcome(a.lead_id, "test_drive_booked", { summary: "Wants Hycross ZX, Sunday 11am", extracted: { model_name: "Innova Hycross", finance_required: true } }));
  const ob = await as(db, "service", outcome(b.lead_id, "hot_lead"));
  assert.equal(oa.handoff, true);
  assert.equal(oa.stage, "Test Drive");
  assert.equal(ob.handoff, true);

  const rows = await all(db, `select id, owner_id, needs_human, handler, temperature, ai_summary, finance_required
    from leads where id in ($1, $2)`, [a.lead_id, b.lead_id]);
  for (const r of rows) {
    assert.equal(r.needs_human, true);
    assert.equal(r.handler, "human");
    assert.equal(r.temperature, "hot");
  }
  assert.notEqual(rows[0].owner_id, rows[1].owner_id, "round-robin spreads the two");
  assert.ok([u.gtTele1, u.gtTele2].includes(rows[0].owner_id));
  const la = rows.find((r) => r.id === a.lead_id);
  assert.equal(la.ai_summary, "Wants Hycross ZX, Sunday 11am");
  assert.equal(la.finance_required, true);

  const t = await one(db, `select count(*) n from tasks where lead_id = $1 and status = 'open'`, [a.lead_id]);
  assert.equal(Number(t.n), 1);
  const n = await one(db, `select count(*) n from notifications where profile_id = $1`, [la.owner_id]);
  assert.ok(Number(n.n) >= 1);
});

test("do-not-call closes as junk and flags the customer", async () => {
  const r = await as(db, "service", lead({ company_code: "GT", pipeline_kind: "new_car", phone: "9810000005" }));
  await as(db, "service", outcome(r.lead_id, "do_not_call"));
  const l = await one(db, `select l.stage_category, c.dnd from leads l join customers c on c.id = l.customer_id where l.id = $1`, [r.lead_id]);
  assert.equal(l.stage_category, "junk");
  assert.equal(l.dnd, true);
  const due = await as(db, "service", (tx) => all(tx, `select * from ai_due_leads((select id from companies where code = 'GT'), null, 1000)`));
  assert.ok(!due.some((d) => d.lead_id === r.lead_id));
});

test("visibility: own, team, branch, company, group, and other companies", async () => {
  // Owned leads from the handoff test above.
  const owned = await all(db, `select id, owner_id from leads where owner_id is not null`);
  const t1 = owned.filter((x) => x.owner_id === u.gtTele1).length;
  const t2 = owned.filter((x) => x.owner_id === u.gtTele2).length;
  const gtTotal = Number((await one(db, `select count(*) n from leads l join companies c on c.id = l.company_id where c.code = 'GT'`)).n);
  const total = Number((await one(db, `select count(*) n from leads`)).n);

  const count = (who) => as(db, who, (tx) => one(tx, `select count(*) n from leads`)).then((x) => Number(x.n));
  assert.equal(await count(u.gtTele1), t1, "telecaller sees only their own");
  assert.equal(await count(u.gtTele2), t2);
  assert.equal(await count(u.gtLead), t1, "team lead sees their report's");
  assert.equal(await count(u.gtAdmin), gtTotal, "company admin sees the whole company");
  assert.equal(await count(u.groupAdmin), total, "group admin sees everything");
  assert.equal(await count(u.hhTele), 0, "HH telecaller owns nothing and sees no GT leads");
  assert.equal(await count("anon"), 0);

  // Branch scope.
  const d = await as(db, "service", lead({ company_code: "GT", pipeline_kind: "finance", phone: "9810000006", branch_name: "Dwarka Showroom" }));
  const seenByMgr = await as(db, u.gtMgrDwarka, (tx) => all(tx, `select id from leads`));
  assert.deepEqual(seenByMgr.map((x) => x.id), [d.lead_id]);
});

test("customers are visible to a company only once it has dealt with them", async () => {
  await as(db, "service", lead({ company_code: "GT", pipeline_kind: "new_car", phone: "9810000099" }));
  const before = await as(db, u.acrTele, (tx) => all(tx, `select id from customers where phone = '+919810000099'`));
  assert.equal(before.length, 0);
  await as(db, "service", lead({ company_code: "ACR", pipeline_kind: "service", phone: "9810000099" }));
  const after = await as(db, u.acrTele, (tx) => all(tx, `select id from customers where phone = '+919810000099'`));
  assert.equal(after.length, 1);
});

test("people change stage and owner only through logged actions", async () => {
  const mine = await one(db, `select id from leads where owner_id = $1 limit 1`, [u.gtTele1]);

  // Details can be edited directly...
  await as(db, u.gtTele1, (tx) => tx.query(`update leads set remarks = 'prefers evening calls', budget = 1500000 where id = $1`, [mine.id]));
  assert.equal((await one(db, `select remarks from leads where id = $1`, [mine.id])).remarks, "prefers evening calls");

  // ...but not the stage or the owner.
  await assert.rejects(
    as(db, u.gtTele1, (tx) => tx.query(`update leads set stage_id = (select id from stages where pipeline_id = leads.pipeline_id and name = 'Booked') where id = $1`, [mine.id])),
    /their own actions/);
  await assert.rejects(
    as(db, u.gtTele1, (tx) => tx.query(`update leads set owner_id = $2 where id = $1`, [mine.id, u.gtTele2])),
    /their own actions/);

  // The logged way works and leaves a trail.
  await as(db, u.gtTele1, (tx) => tx.query(
    `select move_lead_stage($1, (select s.id from stages s join leads l on l.pipeline_id = s.pipeline_id where l.id = $1 and s.name = 'Booked'), null, 'Paid token')`,
    [mine.id]));
  const l = await one(db, `select stage_category from leads where id = $1`, [mine.id]);
  assert.equal(l.stage_category, "won");
  const act = await one(db, `select count(*) n from activities where lead_id = $1 and kind = 'stage_change' and actor_id = $2`, [mine.id, u.gtTele1]);
  assert.equal(Number(act.n), 1);

  // A telecaller cannot give a lead away, nor touch someone else's.
  await assert.rejects(as(db, u.gtTele1, (tx) => tx.query(`select assign_lead($1, $2)`, [mine.id, u.gtTele2])), /yourself/);
  await assert.rejects(as(db, u.gtTele2, (tx) => tx.query(`select log_lead_activity($1, 'note', null, 'hi')`, [mine.id])), /not found/i);
  // The team lead can reassign.
  await as(db, u.gtLead, (tx) => tx.query(`select assign_lead($1, $2)`, [mine.id, u.gtLead]));
});

test("the browser cannot act as an AI agent or the intake worker", async () => {
  const any = await one(db, `select id from leads limit 1`);
  await assert.rejects(as(db, u.gtAdmin, outcome(any.id, "hot_lead")), /permission denied/);
  await assert.rejects(as(db, u.gtAdmin, (tx) => tx.query(`select process_intake_batch(10)`)), /permission denied/);
  await assert.rejects(as(db, "anon", lead({ company_code: "GT", phone: "9810000010" })), /permission denied/);
  // Nor create leads for another company, nor promote themselves.
  await assert.rejects(as(db, u.hhTele, lead({ company_code: "GT", phone: "9810000011" })), /another company/);
  const res = await as(db, u.gtTele1, (tx) => tx.query(`update profiles set role = 'group_admin' where id = $1`, [u.gtTele1]));
  assert.equal(res.affectedRows ?? 0, 0);
  assert.equal((await one(db, `select role from profiles where id = $1`, [u.gtTele1])).role, "telecaller");
});

test("manual entry by a telecaller can keep the lead", async () => {
  const r = await as(db, u.gtTele2, lead({ company_code: "GT", pipeline_kind: "accessories", phone: "9810000012", owner_id: u.gtTele2 }));
  const l = await one(db, `select owner_id, handler, created_via, created_by from leads where id = $1`, [r.lead_id]);
  assert.equal(l.owner_id, u.gtTele2);
  assert.equal(l.handler, "human");
  assert.equal(l.created_via, "human");
  assert.equal(l.created_by, u.gtTele2);
  await assert.rejects(as(db, u.gtTele2, lead({ company_code: "GT", pipeline_kind: "finance", phone: "9810000013", owner_id: u.gtTele1 })), /yourself/);
});

test("read-focused roles (viewer, accounts, marketing) see the company's leads but cannot write them", async () => {
  const gtLead = await one(db, `select l.id from leads l join companies c on c.id = l.company_id where c.code = 'GT' limit 1`);

  // A viewer has company-wide read access...
  const seen = await as(db, u.gtViewer, (tx) => one(tx, `select id from leads where id = $1`, [gtLead.id]));
  assert.equal(seen.id, gtLead.id);

  // ...but none of the write paths, even though the lead is visible to them.
  await assert.rejects(as(db, u.gtViewer, (tx) => tx.query(`select log_lead_activity($1, 'note', null, 'hi')`, [gtLead.id])), /not allowed/i);
  await assert.rejects(as(db, u.gtViewer, (tx) => tx.query(
    `select move_lead_stage($1, (select s.id from stages s join leads l on l.pipeline_id = s.pipeline_id where l.id = $1 limit 1))`,
    [gtLead.id])), /not allowed/i);
  await assert.rejects(as(db, u.gtViewer, (tx) => tx.query(`select take_over_lead($1)`, [gtLead.id])), /not allowed/i);
  await assert.rejects(as(db, u.gtViewer, (tx) => tx.query(`select assign_lead($1, $2)`, [gtLead.id, u.gtViewer])), /not allowed/i);
  await assert.rejects(as(db, u.gtViewer, lead({ company_code: "GT", phone: "9810000099" })), /not allowed/i);

  // Nor the plain-field update the UI otherwise allows a telecaller to make directly.
  const res = await as(db, u.gtViewer, (tx) => tx.query(`update leads set remarks = 'should not stick' where id = $1`, [gtLead.id]));
  assert.equal(res.affectedRows ?? 0, 0);
  assert.notEqual((await one(db, `select remarks from leads where id = $1`, [gtLead.id])).remarks, "should not stick");
});

test("intake queue: created, merged and failed rows", async () => {
  const gt = (await one(db, `select id from companies where code = 'GT'`)).id;
  await db.query(`insert into intake_queue (company_id, payload) values
    ($1, '{"phone":"9810000020","pipeline_kind":"new_car","source_code":"cardekho"}'),
    ($1, '{"phone":"9810000020","pipeline_kind":"new_car","source_code":"carwale"}'),
    ($1, '{"phone":"12","pipeline_kind":"new_car"}')`, [gt]);
  const r = await as(db, "service", (tx) => one(tx, `select process_intake_batch(50) r`));
  assert.deepEqual(r.r, { created: 1, duplicates: 1, failed: 1 });
  const failed = await one(db, `select error from intake_queue where status = 'failed'`);
  assert.match(failed.error, /phone/);
});

test("automation: a rule assigns walk-ins to a pool and marks them hot", async () => {
  const gt = (await one(db, `select id from companies where code = 'GT'`)).id;
  const pool = (await one(db, `insert into assignment_pools (company_id, name) values ($1, 'Showroom floor') returning id`, [gt])).id;
  await db.query(`insert into pool_members (pool_id, profile_id) values ($1, $2)`, [pool, u.gtSc]);
  await db.query(`insert into automation_rules (company_id, name, trigger, conditions, actions) values
    ($1, 'Walk-ins to the floor', 'lead_created', '{"source_codes":["walk_in"]}',
     $2::jsonb)`, [gt, JSON.stringify([
      { type: "assign_pool", pool_id: pool },
      { type: "set_temperature", value: "hot" },
      { type: "create_task", title: "Greet and qualify", due_minutes: 10 },
    ])]);
  const r = await as(db, "service", lead({ company_code: "GT", pipeline_kind: "new_car", phone: "9810000030", source_code: "walk_in" }));
  const l = await one(db, `select owner_id, temperature from leads where id = $1`, [r.lead_id]);
  assert.equal(l.owner_id, u.gtSc);
  assert.equal(l.temperature, "hot");
  const t = await one(db, `select title from tasks where lead_id = $1`, [r.lead_id]);
  assert.equal(t.title, "Greet and qualify");

  // Not a walk-in: the rule does not fire.
  const other = await as(db, "service", lead({ company_code: "GT", pipeline_kind: "new_car", phone: "9810000031", source_code: "google_ads" }));
  assert.equal((await one(db, `select owner_id from leads where id = $1`, [other.lead_id])).owner_id, null);
});

test("dashboard rollups match the leads table", async () => {
  const s = await one(db, `select sum(created) created, sum(won) won, sum(lost) lost, sum(junk) junk from lead_daily_stats`);
  const l = await one(db, `select count(*) created,
    count(*) filter (where stage_category = 'won') won,
    count(*) filter (where stage_category = 'lost') lost,
    count(*) filter (where stage_category = 'junk') junk from leads`);
  assert.deepEqual(
    [s.created, s.won, s.lost, s.junk].map(Number),
    [l.created, l.won, l.lost, l.junk].map(Number));
});

test("Excel import: one call per chunk, bad rows reported, duplicates merged", async () => {
  const rows = [
    { _row: 2, company_code: "HH", pipeline_kind: "service", phone: "9810000040", name: "Ravi", registration_no: "DL8CAF0001" },
    { _row: 3, company_code: "HH", pipeline_kind: "service", phone: "9810000040" },
    { _row: 4, company_code: "HH", pipeline_kind: "service", phone: "not a phone" },
    { _row: 5, company_code: "GT", pipeline_kind: "service", phone: "9810000041" },
  ];
  const r = await as(db, u.hhTele, (tx) => one(tx, `select import_leads($1::jsonb) r`, [JSON.stringify(rows)]));
  assert.equal(r.r.created, 1);
  assert.equal(r.r.duplicates, 1);
  assert.deepEqual(r.r.errors.map((e) => e.row), [4, 5], "bad phone, and another company's row");
});

test("the AI work queue is per company and skips leads with a person", async () => {
  const gt = (await one(db, `select id from companies where code = 'GT'`)).id;
  const due = await as(db, "service", (tx) => all(tx, `select * from ai_due_leads($1, null, 1000)`, [gt]));
  assert.ok(due.length > 0);
  const ids = due.map((d) => d.lead_id);
  const wrong = await one(db, `select count(*) n from leads where id = any($1) and (company_id <> $2 or handler = 'human' or needs_human)`, [ids, gt]);
  assert.equal(Number(wrong.n), 0);
});

test("rebuilding the rollups reproduces what the triggers counted", async () => {
  const before = await all(db, `select company_id, sum(created) c, sum(won) w, sum(lost) l, sum(junk) j
    from lead_daily_stats group by company_id order by company_id`);
  await as(db, "service", (tx) => tx.query(`select rebuild_lead_daily_stats()`));
  const after = await all(db, `select company_id, sum(created) c, sum(won) w, sum(lost) l, sum(junk) j
    from lead_daily_stats group by company_id order by company_id`);
  assert.deepEqual(after, before);
  await assert.rejects(as(db, u.gtAdmin, (tx) => tx.query(`select rebuild_lead_daily_stats()`)), /permission denied/);
});

test("demo backdating spreads leads over the month and keeps the rollups right", async () => {
  const { readFileSync } = await import("node:fs");
  await db.exec(readFileSync(new URL("../supabase/demo/demo_helpers.sql", import.meta.url), "utf8"));
  const n = await as(db, "service", (tx) => one(tx, `select demo_backdate_leads(30) n`));
  assert.ok(n.n > 0);
  const span = await one(db, `select count(distinct ist_day(created_at)) days, min(created_at) > now() - interval '31 days' ok from leads`);
  assert.ok(Number(span.days) > 1);
  assert.equal(span.ok, true);
  const s = await one(db, `select sum(created) c from lead_daily_stats`);
  const l = await one(db, `select count(*) c from leads`);
  assert.equal(Number(s.c), Number(l.c));
  const orphan = await one(db, `select count(*) n from activities_default`);
  assert.equal(Number(orphan.n), 0, "every moved activity found a monthly partition");
});

test("autonomy: the AI may not write off a buyer unless the company allows it", async () => {
  const r = await as(db, "service", lead({ company_code: "GT", pipeline_kind: "new_car", phone: "9810000050" }));
  const o = await as(db, "service", outcome(r.lead_id, "not_interested"));
  assert.equal(o.handoff, true, "goes to a person to confirm");
  const l = await one(db, `select stage_category, needs_human, handoff_reason from leads where id = $1`, [r.lead_id]);
  assert.equal(l.stage_category, "open");
  assert.equal(l.needs_human, true);
  assert.match(l.handoff_reason, /AI suggests closing as Lost/);

  await db.query(`update ai_settings set ai_may_close_lost = true where company_id = (select id from companies where code = 'GT')`);
  const r2 = await as(db, "service", lead({ company_code: "GT", pipeline_kind: "new_car", phone: "9810000051" }));
  await as(db, "service", outcome(r2.lead_id, "not_interested"));
  assert.equal((await one(db, `select stage_category from leads where id = $1`, [r2.lead_id])).stage_category, "lost");
  await db.query(`update ai_settings set ai_may_close_lost = false`);
});

test("autonomy settings: admins change them, staff only read them", async () => {
  const gt = (await one(db, `select id from companies where code = 'GT'`)).id;
  const asTele = await as(db, u.gtTele1, (tx) => tx.query(`update ai_settings set autopilot_enabled = true where company_id = $1`, [gt]));
  assert.equal(asTele.affectedRows ?? 0, 0);
  await as(db, u.gtAdmin, (tx) => tx.query(`update ai_settings set autopilot_enabled = true where company_id = $1`, [gt]));
  assert.equal((await one(db, `select autopilot_enabled from ai_settings where company_id = $1`, [gt])).autopilot_enabled, true);
  await assert.rejects(db.query(`update ai_settings set calling_end = '22:30' where company_id = $1`, [gt]), /check/);
  const hhSeen = await as(db, u.gtTele1, (tx) => all(tx, `select company_id from ai_settings`));
  assert.deepEqual(hhSeen.map((x) => x.company_id), [gt]);
});

test("lead score rises with buying signals and falls with unanswered calls", async () => {
  const r = await as(db, "service", lead({ company_code: "HH", pipeline_kind: "new_car", phone: "9810000060" }));
  const base = (await one(db, `select score from leads where id = $1`, [r.lead_id])).score;
  await as(db, "service", outcome(r.lead_id, "interested", { extracted: { model_name: "Creta", budget: 1500000 } }));
  const keen = (await one(db, `select score from leads where id = $1`, [r.lead_id])).score;
  assert.ok(keen > base, `${keen} > ${base}`);
  for (let i = 0; i < 4; i++) await as(db, "service", outcome(r.lead_id, "no_answer"));
  const cold = (await one(db, `select score from leads where id = $1`, [r.lead_id])).score;
  assert.ok(cold < keen, `${cold} < ${keen}`);
  assert.ok(cold >= 0 && keen <= 100);
});

test("knowledge base is per company and only admins write it", async () => {
  const hh = (await one(db, `select id from companies where code = 'HH'`)).id;
  await as(db, u.hhTele, (tx) => assert.rejects(tx.query(`insert into knowledge_items (company_id, kind, title, body) values ($1, 'faq', 'x', 'y')`, [hh])));
  await db.query(`insert into knowledge_items (company_id, kind, title, body) values ($1, 'faq', 'Timings', '10 to 7')`, [hh]);
  assert.equal((await as(db, u.hhTele, (tx) => all(tx, `select title from knowledge_items`))).length, 1);
  assert.equal((await as(db, u.gtTele1, (tx) => all(tx, `select title from knowledge_items`))).length, 0);
});

test("AI outcomes are counted per day for the control room, visible to managers only", async () => {
  const r = await as(db, "service", lead({ company_code: "ACR", pipeline_kind: "service", phone: "9810000070" }));
  const before = Number((await one(db, `select coalesce(sum(n), 0) n from ai_outcome_daily where outcome = 'appointment_booked'`)).n);
  await as(db, "service", outcome(r.lead_id, "appointment_booked"));
  const after = Number((await one(db, `select coalesce(sum(n), 0) n from ai_outcome_daily where outcome = 'appointment_booked'`)).n);
  assert.equal(after, before + 1);
  const tele = await as(db, u.acrTele, (tx) => all(tx, `select * from ai_outcome_daily`));
  assert.equal(tele.length, 0, "own-scope staff don't see company numbers");
});

test("escalate_leads notifies an overdue handoff's owner once per stretch", async () => {
  // Checked per-lead, not via the aggregate count: the demo-backdating
  // test above already left other handed-off leads sitting in the past,
  // so escalate_leads() legitimately processes more than this one lead.
  const r = await as(db, "service", lead({ company_code: "GT", pipeline_kind: "new_car", phone: "9810000080" }));
  await as(db, "service", outcome(r.lead_id, "hot_lead"));
  const before = await one(db, `select owner_id from leads where id = $1`, [r.lead_id]);
  assert.ok(before.owner_id, "handoff assigns an owner");

  await as(db, "service", (tx) => tx.query(`select escalate_leads()`));
  assert.equal((await one(db, `select escalated_at from leads where id = $1`, [r.lead_id])).escalated_at, null, "not overdue yet");

  await db.query(`update leads set handoff_at = now() - interval '1 hour' where id = $1`, [r.lead_id]);
  await as(db, "service", (tx) => tx.query(`select escalate_leads()`));
  const first = (await one(db, `select escalated_at from leads where id = $1`, [r.lead_id])).escalated_at;
  assert.ok(first, "now overdue, so escalated");
  // The handoff itself already notified the owner once (a different
  // title); this checks only the escalation notification.
  const notified = await one(db,
    `select count(*) n from notifications where profile_id = $1 and link = '/crm/leads/' || $2 and title like 'Handoff waiting%'`,
    [before.owner_id, r.lead_id]);
  assert.equal(Number(notified.n), 1);

  await as(db, "service", (tx) => tx.query(`select escalate_leads()`));
  const second = (await one(db, `select escalated_at from leads where id = $1`, [r.lead_id])).escalated_at;
  assert.deepEqual(second, first, "same stretch of silence isn't notified twice");
});

test("generate_due_campaign_leads opens one service-due lead per due date, and skips insurance for ACR", async () => {
  const gt = (await one(db, `select id from companies where code = 'GT'`)).id;
  const acr = (await one(db, `select id from companies where code = 'ACR'`)).id;
  const cust = await one(db, `insert into customers (full_name, phone) values ('Campaign Test', '+919810009999') returning id`);
  await db.query(`insert into vehicles (customer_id, sold_by_company_id, next_service_due, registration_no)
    values ($1, $2, current_date + 3, 'DL01CAMP01')`, [cust.id, gt]);
  const acrCust = await one(db, `insert into customers (full_name, phone) values ('ACR No Insurance', '+919810009997') returning id`);
  await db.query(`insert into vehicles (customer_id, sold_by_company_id, insurance_expiry, registration_no)
    values ($1, $2, current_date + 5, 'DL01ACRINS') returning id`, [acrCust.id, acr]);

  const res = (await as(db, "service", (tx) => one(tx, `select generate_due_campaign_leads() r`))).r;
  assert.ok(res.service_due >= 1);

  const l = await one(db, `select p.kind, ls.code from leads l
    join pipelines p on p.id = l.pipeline_id join lead_sources ls on ls.id = l.source_id
    where l.customer_id = $1`, [cust.id]);
  assert.equal(l.kind, "service");
  assert.equal(l.code, "service_due");

  // ACR has no insurance pipeline, so nothing opens for that vehicle.
  const acrLeads = await one(db, `select count(*) n from leads where customer_id = $1`, [acrCust.id]);
  assert.equal(Number(acrLeads.n), 0);

  const res2 = (await as(db, "service", (tx) => one(tx, `select generate_due_campaign_leads() r`))).r;
  assert.equal(res2.service_due, 0, "already campaigned for this due date");
});

test("due_anniversaries respects the configured template and marks sent", async () => {
  const gt = (await one(db, `select id from companies where code = 'GT'`)).id;
  await db.query(`update ai_settings set anniversary_template = 'purchase_anniversary' where company_id = $1`, [gt]);
  const cust = await one(db, `insert into customers (full_name, phone) values ('Anniv Test', '+919810009998') returning id`);
  const veh = await one(db, `insert into vehicles (customer_id, sold_by_company_id, sale_date, registration_no)
    values ($1, $2, (current_date - interval '2 years')::date, 'DL01ANNIV1') returning id`, [cust.id, gt]);

  let due = await as(db, "service", (tx) => all(tx, `select * from due_anniversaries()`));
  let row = due.find((d) => d.vehicle_id === veh.id);
  assert.ok(row, "today's anniversary is due");
  assert.equal(row.template, "purchase_anniversary");
  assert.equal(row.years, 2);

  await as(db, "service", (tx) => tx.query(`select mark_anniversary_sent($1)`, [veh.id]));
  due = await as(db, "service", (tx) => all(tx, `select * from due_anniversaries()`));
  assert.ok(!due.some((d) => d.vehicle_id === veh.id), "won't resend this year");
});

test("send_daily_digest runs and only the service role may call these automations", async () => {
  const res = (await as(db, "service", (tx) => one(tx, `select send_daily_digest() r`))).r;
  assert.equal(typeof res.notified, "number");

  await assert.rejects(as(db, u.gtAdmin, (tx) => tx.query(`select escalate_leads()`)), /permission denied/);
  await assert.rejects(as(db, u.gtAdmin, (tx) => tx.query(`select generate_due_campaign_leads()`)), /permission denied/);
  await assert.rejects(as(db, u.gtAdmin, (tx) => tx.query(`select * from due_anniversaries()`)), /permission denied/);
  await assert.rejects(as(db, u.gtAdmin, (tx) => tx.query(`select send_daily_digest()`)), /permission denied/);
});

test("due_whatsapp_outreach steps through opening -> nudge -> final -> escalate, and a reply stops it", async () => {
  const gt = (await one(db, `select id from companies where code = 'GT'`)).id;
  await db.query(`update ai_settings set
      whatsapp_opening_template = 'opening_tpl', whatsapp_nudge_template = 'nudge_tpl', whatsapp_nudge_after_hours = 1,
      whatsapp_final_template = 'final_tpl', whatsapp_final_after_hours = 1
    where company_id = $1`, [gt]);

  const r = await as(db, "service", lead({ company_code: "GT", pipeline_kind: "new_car", phone: "9810000090", name: "Outreach Test" }));
  // AI-handled by default (new_car routes to Rootle); the outreach sequence only cares that it's AI, not which channel.
  await db.query(`update leads set handler = 'ai_chatbot', needs_human = false where id = $1`, [r.lead_id]);

  let due = await as(db, "service", (tx) => all(tx, `select * from due_whatsapp_outreach()`));
  let mine = due.find((d) => d.lead_id === r.lead_id);
  assert.equal(mine.step, "opening");
  assert.equal(mine.template, "opening_tpl");

  await as(db, "service", (tx) => tx.query(`select log_whatsapp_outreach($1, 'opening_sent', 'Hi Outreach Test...')`, [r.lead_id]));
  due = await as(db, "service", (tx) => all(tx, `select * from due_whatsapp_outreach()`));
  assert.ok(!due.some((d) => d.lead_id === r.lead_id), "not due again immediately");

  // Backdate the opening send past the nudge window.
  await db.query(`update activities set occurred_at = now() - interval '2 hours' where lead_id = $1 and outcome = 'opening_sent'`, [r.lead_id]);
  due = await as(db, "service", (tx) => all(tx, `select * from due_whatsapp_outreach()`));
  mine = due.find((d) => d.lead_id === r.lead_id);
  assert.equal(mine.step, "nudge");
  assert.equal(mine.template, "nudge_tpl");

  await as(db, "service", (tx) => tx.query(`select log_whatsapp_outreach($1, 'nudge_sent', 'Just following up...')`, [r.lead_id]));
  await db.query(`update activities set occurred_at = now() - interval '2 hours' where lead_id = $1 and outcome = 'nudge_sent'`, [r.lead_id]);
  due = await as(db, "service", (tx) => all(tx, `select * from due_whatsapp_outreach()`));
  mine = due.find((d) => d.lead_id === r.lead_id);
  assert.equal(mine.step, "final");
  assert.equal(mine.template, "final_tpl");

  await as(db, "service", (tx) => tx.query(`select log_whatsapp_outreach($1, 'final_sent', 'Last attempt...')`, [r.lead_id]));
  await db.query(`update activities set occurred_at = now() - interval '2 hours' where lead_id = $1 and outcome = 'final_sent'`, [r.lead_id]);
  due = await as(db, "service", (tx) => all(tx, `select * from due_whatsapp_outreach()`));
  mine = due.find((d) => d.lead_id === r.lead_id);
  assert.equal(mine.step, "escalate");
  assert.equal(mine.template, null);

  // A second lead: a reply right after the opening stops the sequence.
  const r2 = await as(db, "service", lead({ company_code: "GT", pipeline_kind: "new_car", phone: "9810000091", name: "Replied" }));
  await db.query(`update leads set handler = 'ai_chatbot', needs_human = false where id = $1`, [r2.lead_id]);
  await as(db, "service", (tx) => tx.query(`select log_whatsapp_outreach($1, 'opening_sent', 'Hi Replied...')`, [r2.lead_id]));
  await db.query(`update activities set occurred_at = now() - interval '2 hours' where lead_id = $1 and outcome = 'opening_sent'`, [r2.lead_id]);
  const leadRow = await one(db, `select customer_id, company_id from leads where id = $1`, [r2.lead_id]);
  await db.query(`insert into activities (lead_id, customer_id, company_id, kind, direction, actor_type, body, meta)
    values ($1, $2, $3, 'whatsapp', 'inbound', 'system', 'Haan bolo', '{"from":"customer"}'::jsonb)`,
    [r2.lead_id, leadRow.customer_id, leadRow.company_id]);
  due = await as(db, "service", (tx) => all(tx, `select * from due_whatsapp_outreach()`));
  assert.ok(!due.some((d) => d.lead_id === r2.lead_id), "a reply stops the sequence");

  await assert.rejects(as(db, u.gtAdmin, (tx) => tx.query(`select * from due_whatsapp_outreach()`)), /permission denied/);
  await assert.rejects(as(db, u.gtAdmin, (tx) => tx.query(`select log_whatsapp_outreach($1, 'opening_sent', 'x')`, [r.lead_id])), /permission denied/);
});

test("skip_ai_routing keeps a bulk-imported lead unrouted: human, unowned, no auto follow-up", async () => {
  // new_car routes to the AI by default -- skip_ai_routing should override that.
  const r = await as(db, "service", lead({
    company_code: "GT", pipeline_kind: "new_car", phone: "9810000085", name: "Old Bitrix Deal",
    external_ref: "999001", created_via: "integration", skip_ai_routing: true,
  }));
  assert.equal(r.duplicate, false);
  const l = await one(db, `select handler, owner_id, ai_agent_id, next_followup_at from leads where id = $1`, [r.lead_id]);
  assert.equal(l.handler, "human");
  assert.equal(l.owner_id, null);
  assert.equal(l.ai_agent_id, null);
  assert.equal(l.next_followup_at, null, "no autopilot/pool follow-up should be scheduled for a historical backfill");

  // A second bulk-import call for the same phone/pipeline merges as a
  // duplicate without reviving an AI follow-up clock either.
  const again = await as(db, "service", lead({
    company_code: "GT", pipeline_kind: "new_car", phone: "9810000085", external_ref: "999001", skip_ai_routing: true,
  }));
  assert.equal(again.duplicate, true);
  const l2 = await one(db, `select next_followup_at from leads where id = $1`, [r.lead_id]);
  assert.equal(l2.next_followup_at, null);

  // An explicit owner is still honored in bulk mode.
  const withOwner = await as(db, "service", lead({
    company_code: "GT", pipeline_kind: "new_car", phone: "9810000086", skip_ai_routing: true, owner_id: u.gtTele1,
  }));
  const l3 = await one(db, `select handler, owner_id from leads where id = $1`, [withOwner.lead_id]);
  assert.equal(l3.handler, "human");
  assert.equal(l3.owner_id, u.gtTele1);
});
