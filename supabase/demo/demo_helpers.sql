-- =====================================================================
-- DEMO ONLY — never run on the production project.
--
-- Helpers for scripts/seed-demo.mjs. Kept out of supabase/migrations so
-- they never reach production. Run in the SQL editor of the demo project
-- before `npm run seed:demo`; drop them afterwards with the last statement.
-- =====================================================================

-- Spreads every lead (and its history) over the last p_days so the demo
-- dashboard shows a month of activity rather than one busy afternoon, then
-- rebuilds the dashboard rollups to match. Open follow-ups stay current.
create or replace function demo_backdate_leads(p_days int default 30)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  create temp table _shift on commit drop as
    select id, make_interval(secs => floor(random() * p_days * 86400)::int) d from leads;

  -- Moves rows between monthly partitions where needed; Postgres handles it.
  update activities a set occurred_at = a.occurred_at - s.d from _shift s where s.id = a.lead_id;
  update tasks t set created_at = t.created_at - s.d from _shift s where s.id = t.lead_id;
  update leads l set
    created_at = l.created_at - s.d,
    stage_changed_at = l.stage_changed_at - s.d,
    closed_at = l.closed_at - s.d,
    handoff_at = l.handoff_at - s.d,
    first_response_at = l.first_response_at - s.d,
    last_activity_at = l.last_activity_at - s.d
  from _shift s where s.id = l.id;
  get diagnostics n = row_count;

  update customers c set created_at = x.first
  from (select customer_id, min(created_at) first from leads group by customer_id) x
  where x.customer_id = c.id;

  perform rebuild_lead_daily_stats();

  delete from ai_outcome_daily;
  insert into ai_outcome_daily (day, company_id, outcome, channel, n)
  select ist_day(occurred_at), company_id, outcome, kind::text, count(*)
  from activities
  where actor_type in ('ai_caller', 'ai_chatbot') and outcome is not null
  group by 1, 2, 3, 4;
  return n;
end $$;

revoke execute on function demo_backdate_leads(int) from public, anon, authenticated;
grant execute on function demo_backdate_leads(int) to service_role;

-- When the demo is set up:
-- drop function demo_backdate_leads(int);
