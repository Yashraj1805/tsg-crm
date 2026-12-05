create index demo_sales_open_tasks_due
  on demo_sales_deal_activity (workspace_id, due_on, id)
  where kind = 'task' and completed_at is null;

-- Count and sum only the current user's demo rows under the existing RLS
-- policies. Keep currency totals separate and return a small task preview.
create function demo_sales_dashboard(p_workspace uuid, p_today date) returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  with stage_values as (
    select stage, currency, count(*) as deal_count, sum(amount) as total_amount
    from demo_sales_deals
    where workspace_id = p_workspace
    group by stage, currency
  ),
  overdue as not materialized (
    select id, deal_id, body, due_on
    from demo_sales_deal_activity
    where workspace_id = p_workspace and kind = 'task'
      and completed_at is null and due_on < p_today
  ),
  preview as (
    select o.id, o.deal_id, o.body, o.due_on, d.title as deal_title
    from overdue o
    join demo_sales_deals d on d.workspace_id = p_workspace and d.id = o.deal_id
    order by o.due_on, o.id
    limit 5
  )
  select jsonb_build_object(
    'stage_values', coalesce((select jsonb_agg(to_jsonb(s) order by s.stage, s.currency) from stage_values s), '[]'::jsonb),
    'overdue_count', (select count(*) from overdue),
    'overdue_tasks', coalesce((select jsonb_agg(to_jsonb(t) order by t.due_on, t.id) from preview t), '[]'::jsonb)
  )
  from demo_sales_workspaces
  where id = p_workspace and owner_id = (select auth.uid());
$$;

revoke all on function demo_sales_dashboard(uuid, date) from public, anon, authenticated;
grant execute on function demo_sales_dashboard(uuid, date) to authenticated;
