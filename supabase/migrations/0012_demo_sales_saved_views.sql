-- Personal, named filter presets for the fictional Sales Demo.
create table demo_sales_saved_views (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references demo_sales_workspaces(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  name_key text generated always as (lower(btrim(name))) stored,
  layout text not null check (layout in ('board', 'list')),
  q text not null default '' check (char_length(q) <= 120),
  stage text check (stage in ('new', 'qualified', 'proposal', 'won', 'lost')),
  owner_filter text check (owner_filter in ('alex', 'sam', 'taylor', 'unassigned')),
  follow_up text check (follow_up in ('overdue', 'scheduled', 'none')),
  unique (workspace_id, name_key)
);
alter table demo_sales_saved_views enable row level security;
revoke all on demo_sales_saved_views from public, anon, authenticated;
grant select, delete on demo_sales_saved_views to authenticated;
grant insert (workspace_id, name, layout, q, stage, owner_filter, follow_up) on demo_sales_saved_views to authenticated;

create policy demo_sales_saved_views_read on demo_sales_saved_views for select to authenticated
  using (workspace_id in (select id from demo_sales_workspaces));
create policy demo_sales_saved_views_add on demo_sales_saved_views for insert to authenticated
  with check (workspace_id in (select id from demo_sales_workspaces));
create policy demo_sales_saved_views_remove on demo_sales_saved_views for delete to authenticated
  using (workspace_id in (select id from demo_sales_workspaces));

create index demo_sales_deals_workspace_title on demo_sales_deals (workspace_id, title, id);
create index demo_sales_deals_workspace_stage_title on demo_sales_deals (workspace_id, stage, title, id);
create index demo_sales_deal_next_task on demo_sales_deal_activity (workspace_id, deal_id, due_on)
  where kind = 'task' and completed_at is null;

-- Board columns use bounded stage pages. The List uses the same filters with a keyset cursor.
create function demo_sales_deal_page(
  p_workspace uuid, p_today date, p_search text, p_stage text, p_owner text,
  p_follow_up text, p_cursor uuid, p_limit integer
) returns table (
  id uuid, title text, account_id uuid, contact_id uuid, stage text, amount numeric,
  currency text, expected_close date, owner_key text, next_follow_up date
)
language sql stable security invoker set search_path = public, pg_temp as $$
  select d.id, d.title, d.account_id, d.contact_id, d.stage, d.amount,
         d.currency, d.expected_close, d.owner_key, f.due_on
  from demo_sales_deals d
  left join demo_sales_deals cursor on cursor.workspace_id = p_workspace and cursor.id = p_cursor
  left join demo_sales_accounts a on a.workspace_id = d.workspace_id and a.id = d.account_id
  left join demo_sales_contacts c on c.workspace_id = d.workspace_id and c.id = d.contact_id
  left join lateral (
    select t.due_on from demo_sales_deal_activity t
    where t.workspace_id = d.workspace_id and t.deal_id = d.id and t.kind = 'task' and t.completed_at is null
    order by t.due_on limit 1
  ) f on true
  where d.workspace_id = p_workspace
    and (p_cursor is null or (d.title, d.id) > (cursor.title, cursor.id))
    and (p_stage is null or d.stage = p_stage)
    and (p_owner is null or (p_owner = 'unassigned' and d.owner_key is null) or d.owner_key = p_owner)
    and (coalesce(p_search, '') = '' or
      strpos(lower(d.title), lower(p_search)) > 0 or
      strpos(lower(a.name), lower(p_search)) > 0 or
      strpos(lower(c.name), lower(p_search)) > 0)
    and (p_follow_up is null
      or (p_follow_up = 'overdue' and f.due_on < p_today)
      or (p_follow_up = 'scheduled' and f.due_on >= p_today)
      or (p_follow_up = 'none' and f.due_on is null))
  order by d.title, d.id
  limit least(greatest(coalesce(p_limit, 1), 1), 26);
$$;
revoke all on function demo_sales_deal_page(uuid,date,text,text,text,text,uuid,integer) from public, anon, authenticated;
grant execute on function demo_sales_deal_page(uuid,date,text,text,text,text,uuid,integer) to authenticated;

create function demo_sales_account_deal_counts(p_workspace uuid)
returns table (account_id uuid, deal_count bigint)
language sql stable security invoker set search_path = public, pg_temp as $$
  select d.account_id, count(*) from demo_sales_deals d
    where d.workspace_id = p_workspace and d.account_id is not null
    group by d.account_id;
$$;
revoke all on function demo_sales_account_deal_counts(uuid) from public, anon, authenticated;
grant execute on function demo_sales_account_deal_counts(uuid) to authenticated;
