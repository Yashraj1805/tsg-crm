-- Custom stages are private to a demo workspace. Null pipeline IDs retain the
-- existing built-in Sales pipeline and its conversion and dashboard semantics.
create table demo_sales_pipelines (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references demo_sales_workspaces(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  name_key text generated always as (lower(btrim(name))) stored,
  unique (workspace_id, id),
  unique (workspace_id, name_key)
);
create table demo_sales_pipeline_stages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  pipeline_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  name_key text generated always as (lower(btrim(name))) stored,
  outcome text not null check (outcome in ('new', 'won', 'lost')),
  position smallint not null default 1 check (position between 1 and 100),
  foreign key (workspace_id, pipeline_id) references demo_sales_pipelines (workspace_id, id) on delete cascade,
  unique (workspace_id, pipeline_id, id),
  unique (workspace_id, pipeline_id, id, outcome),
  unique (workspace_id, pipeline_id, name_key)
);

alter table demo_sales_pipelines enable row level security;
alter table demo_sales_pipeline_stages enable row level security;
revoke all on demo_sales_pipelines, demo_sales_pipeline_stages from public, anon, authenticated;
grant select on demo_sales_pipelines, demo_sales_pipeline_stages to authenticated;
grant insert (workspace_id, name) on demo_sales_pipelines to authenticated;
grant insert (workspace_id, pipeline_id, name, outcome, position) on demo_sales_pipeline_stages to authenticated;
create policy demo_sales_pipelines_read on demo_sales_pipelines for select to authenticated
  using (workspace_id in (select id from demo_sales_workspaces));
create policy demo_sales_pipelines_add on demo_sales_pipelines for insert to authenticated
  with check (workspace_id in (select id from demo_sales_workspaces));
create policy demo_sales_pipeline_stages_read on demo_sales_pipeline_stages for select to authenticated
  using (workspace_id in (select id from demo_sales_workspaces));
create policy demo_sales_pipeline_stages_add on demo_sales_pipeline_stages for insert to authenticated
  with check (workspace_id in (select id from demo_sales_workspaces));

alter table demo_sales_deals
  add column pipeline_id uuid,
  add column pipeline_stage_id uuid,
  add column lost_reason text,
  add constraint demo_sales_deal_pipeline_stage_pair
    check ((pipeline_id is null) = (pipeline_stage_id is null)),
  add constraint demo_sales_deal_custom_stage
    foreign key (workspace_id, pipeline_id, pipeline_stage_id, stage)
    references demo_sales_pipeline_stages (workspace_id, pipeline_id, id, outcome),
  add constraint demo_sales_deal_lost_reason_length check (char_length(lost_reason) <= 300);

create function demo_sales_validate_lost_reason() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.stage <> 'lost' then
    new.lost_reason := null;
    return new;
  end if;
  new.lost_reason := nullif(regexp_replace(new.lost_reason, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  -- Existing closed deals may have no legacy reason. Ordinary edits still work.
  if new.lost_reason is null and (
    tg_op = 'INSERT' or old.stage <> 'lost' or old.lost_reason is not null
    or old.pipeline_stage_id is distinct from new.pipeline_stage_id
  ) then
    raise exception 'Enter a reason before marking a deal Lost'
      using errcode = '23514', constraint = 'demo_sales_deal_lost_reason_required';
  end if;
  return new;
end;
$$;
create trigger demo_sales_validate_lost_reason before insert or update
  on demo_sales_deals for each row execute function demo_sales_validate_lost_reason();

alter table demo_sales_saved_views
  add column pipeline_id uuid,
  add column pipeline_stage_id uuid,
  add constraint demo_sales_saved_view_pipeline
    foreign key (workspace_id, pipeline_id) references demo_sales_pipelines (workspace_id, id) on delete cascade,
  add constraint demo_sales_saved_view_pipeline_stage
    foreign key (workspace_id, pipeline_id, pipeline_stage_id)
    references demo_sales_pipeline_stages (workspace_id, pipeline_id, id) on delete cascade,
  add constraint demo_sales_saved_view_pipeline_scope
    check ((pipeline_stage_id is null or pipeline_id is not null) and (stage is null or pipeline_id is null));
grant insert (pipeline_id, pipeline_stage_id) on demo_sales_saved_views to authenticated;

create index demo_sales_deals_pipeline_sort on demo_sales_deals (workspace_id, pipeline_id, title, id);
create index demo_sales_deals_pipeline_stage_sort on demo_sales_deals (workspace_id, pipeline_id, pipeline_stage_id, title, id);

-- Keep the prior RPC available during deployment. The new one scopes every page
-- to the selected pipeline, including the cursor and the board stage.
create function demo_sales_pipeline_deal_page(
  p_workspace uuid, p_pipeline uuid, p_pipeline_stage uuid, p_today date,
  p_search text, p_stage text, p_owner text, p_follow_up text, p_cursor uuid, p_limit integer
) returns table (
  id uuid, title text, account_id uuid, contact_id uuid, stage text, amount numeric,
  currency text, expected_close date, owner_key text, next_follow_up date,
  pipeline_id uuid, pipeline_stage_id uuid, lost_reason text
)
language sql stable security invoker set search_path = public, pg_temp as $$
  select d.id,d.title,d.account_id,d.contact_id,d.stage,d.amount,d.currency,d.expected_close,
         d.owner_key,f.due_on,d.pipeline_id,d.pipeline_stage_id,d.lost_reason
  from demo_sales_deals d
  left join demo_sales_deals at_cursor on at_cursor.workspace_id = p_workspace and at_cursor.id = p_cursor
    and at_cursor.pipeline_id is not distinct from p_pipeline
  left join demo_sales_accounts a on a.workspace_id = d.workspace_id and a.id = d.account_id
  left join demo_sales_contacts c on c.workspace_id = d.workspace_id and c.id = d.contact_id
  left join lateral (
    select t.due_on from demo_sales_deal_activity t
    where t.workspace_id = d.workspace_id and t.deal_id = d.id and t.kind = 'task' and t.completed_at is null
    order by t.due_on limit 1
  ) f on true
  where d.workspace_id = p_workspace and
    ((p_pipeline is null and d.pipeline_id is null) or d.pipeline_id = p_pipeline)
    and (p_cursor is null or (d.title, d.id) > (at_cursor.title, at_cursor.id))
    and (p_pipeline_stage is null or d.pipeline_stage_id = p_pipeline_stage)
    and (p_stage is null or d.stage = p_stage)
    and (p_owner is null or (p_owner = 'unassigned' and d.owner_key is null) or d.owner_key = p_owner)
    and (coalesce(p_search, '') = '' or strpos(lower(d.title), lower(p_search)) > 0
      or strpos(lower(a.name), lower(p_search)) > 0 or strpos(lower(c.name), lower(p_search)) > 0)
    and (p_follow_up is null
      or (p_follow_up = 'overdue' and f.due_on < p_today)
      or (p_follow_up = 'scheduled' and f.due_on >= p_today)
      or (p_follow_up = 'none' and f.due_on is null))
  order by d.title, d.id
  limit least(greatest(coalesce(p_limit, 1), 1), 26);
$$;
revoke all on function demo_sales_pipeline_deal_page(uuid,uuid,uuid,date,text,text,text,text,uuid,integer) from public, anon, authenticated;
grant execute on function demo_sales_pipeline_deal_page(uuid,uuid,uuid,date,text,text,text,text,uuid,integer) to authenticated;
