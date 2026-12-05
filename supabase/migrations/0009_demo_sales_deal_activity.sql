-- Owner choices are fictional labels in each personal demo, not staff IDs.
alter table demo_sales_deals add column owner_key text
  check (owner_key in ('alex', 'sam', 'taylor'));
alter table demo_sales_deals add constraint demo_sales_deals_workspace_id_key unique (workspace_id, id);

create table demo_sales_deal_activity (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  deal_id uuid not null,
  kind text not null check (kind in ('note', 'task')),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  due_on date,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  foreign key (workspace_id, deal_id) references demo_sales_deals(workspace_id, id) on delete cascade,
  check (
    (kind = 'note' and due_on is null and completed_at is null)
    or (kind = 'task' and due_on is not null and char_length(btrim(body)) <= 160)
  ),
  check (completed_at is null or completed_at >= created_at)
);
create index demo_sales_deal_activity_timeline
  on demo_sales_deal_activity (workspace_id, deal_id, created_at desc, id desc);

alter table demo_sales_deal_activity enable row level security;
revoke all on demo_sales_deal_activity from public, anon, authenticated;
grant select on demo_sales_deal_activity to authenticated;
grant insert (workspace_id, deal_id, kind, body, due_on) on demo_sales_deal_activity to authenticated;
grant update (completed_at) on demo_sales_deal_activity to authenticated;

create policy demo_sales_activity_read on demo_sales_deal_activity for select to authenticated
  using (workspace_id in (select id from demo_sales_workspaces));
create policy demo_sales_activity_add on demo_sales_deal_activity for insert to authenticated
  with check (workspace_id in (select id from demo_sales_workspaces));
create policy demo_sales_activity_complete on demo_sales_deal_activity for update to authenticated
  using (kind = 'task' and completed_at is null and workspace_id in (select id from demo_sales_workspaces))
  with check (kind = 'task' and completed_at is not null and workspace_id in (select id from demo_sales_workspaces));
