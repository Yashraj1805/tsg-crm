-- =====================================================================
-- Proactive automations: SLA / stale-lead escalation, service-due and
-- insurance-renewal campaigns, purchase-anniversary offers, and a daily
-- digest for admins. All driven by cron (service role); nothing here is
-- reachable from the browser.
-- =====================================================================

alter table ai_settings
  add column stale_lead_days int not null default 3 check (stale_lead_days > 0),
  add column service_due_days_before int not null default 7 check (service_due_days_before > 0),
  add column insurance_renewal_days_before int not null default 15 check (insurance_renewal_days_before > 0),
  -- Name of an approved WhatsApp template to send on a vehicle's purchase
  -- anniversary. Null = the feature stays off for that company (no guessed
  -- template name, no fake send).
  add column anniversary_template text;

alter table leads
  -- When this lead was last escalated (overdue handoff or gone quiet), so
  -- the same person isn't notified again for the same stretch of silence.
  add column escalated_at timestamptz;

alter table vehicles
  add column service_campaign_sent_for date,
  add column insurance_campaign_sent_for date,
  add column anniversary_sent_year int;

-- ---------------------------------------------------------------------
-- Escalations: a handoff waiting past the response target, or an open
-- lead with an owner that has gone quiet. One notification per stretch
-- of silence -- escalated_at is compared against handoff_at /
-- last_activity_at, so a fresh handoff or a new activity clears it.
-- ---------------------------------------------------------------------
create or replace function escalate_leads() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  l record;
  v_overdue int := 0;
  v_stale int := 0;
begin
  for l in
    select lead.id, lead.lead_no, lead.owner_id, lead.handoff_reason
    from leads lead join ai_settings s on s.company_id = lead.company_id
    where lead.stage_category = 'open' and lead.needs_human and lead.handoff_at is not null
      and lead.owner_id is not null
      and now() - lead.handoff_at > make_interval(mins => s.handoff_sla_minutes)
      and (lead.escalated_at is null or lead.escalated_at < lead.handoff_at)
  loop
    perform notify(l.owner_id, 'Handoff waiting: ' || l.lead_no, l.handoff_reason, '/crm/leads/' || l.id);
    update leads set escalated_at = now() where id = l.id;
    v_overdue := v_overdue + 1;
  end loop;

  for l in
    select lead.id, lead.lead_no, lead.owner_id
    from leads lead join ai_settings s on s.company_id = lead.company_id
    where lead.stage_category = 'open' and lead.handler = 'human' and lead.owner_id is not null
      and not lead.needs_human
      and now() - lead.last_activity_at > make_interval(days => s.stale_lead_days)
      and (lead.escalated_at is null or lead.escalated_at < lead.last_activity_at)
  loop
    perform notify(l.owner_id, 'Gone quiet: ' || l.lead_no, 'No activity in a while -- follow up?', '/crm/leads/' || l.id);
    update leads set escalated_at = now() where id = l.id;
    v_stale := v_stale + 1;
  end loop;

  return jsonb_build_object('overdue_handoffs', v_overdue, 'stale_leads', v_stale);
end $$;

-- ---------------------------------------------------------------------
-- Service-due and insurance-renewal campaigns: one lead per vehicle per
-- due date, opened through the normal create_or_merge_lead (so AI-first
-- routing, dedupe and numbering all work exactly as any other source).
-- Marking *_sent_for stops it from re-firing every day until the date
-- itself changes (i.e. the vehicle was actually serviced / renewed).
-- ---------------------------------------------------------------------
create or replace function generate_due_campaign_leads() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v record;
  v_service int := 0;
  v_insurance int := 0;
begin
  for v in
    select vh.id as vehicle_id, vh.sold_by_company_id as company_id, c.phone, vh.next_service_due
    from vehicles vh
    join ai_settings s on s.company_id = vh.sold_by_company_id
    join customers c on c.id = vh.customer_id
    join pipelines p on p.company_id = vh.sold_by_company_id and p.kind = 'service' and p.active
    where vh.sold_by_company_id is not null and vh.next_service_due is not null
      and vh.next_service_due <= current_date + make_interval(days => s.service_due_days_before)
      and vh.next_service_due is distinct from vh.service_campaign_sent_for
  loop
    perform create_or_merge_lead(jsonb_build_object(
      'company_id', v.company_id, 'pipeline_kind', 'service', 'phone', v.phone,
      'source_code', 'service_due', 'created_via', 'automation'));
    update vehicles set service_campaign_sent_for = v.next_service_due where id = v.vehicle_id;
    v_service := v_service + 1;
  end loop;

  for v in
    select vh.id as vehicle_id, vh.sold_by_company_id as company_id, c.phone, vh.insurance_expiry
    from vehicles vh
    join ai_settings s on s.company_id = vh.sold_by_company_id
    join customers c on c.id = vh.customer_id
    join pipelines p on p.company_id = vh.sold_by_company_id and p.kind = 'insurance' and p.active
    where vh.sold_by_company_id is not null and vh.insurance_expiry is not null
      and vh.insurance_expiry <= current_date + make_interval(days => s.insurance_renewal_days_before)
      and vh.insurance_expiry is distinct from vh.insurance_campaign_sent_for
  loop
    perform create_or_merge_lead(jsonb_build_object(
      'company_id', v.company_id, 'pipeline_kind', 'insurance', 'phone', v.phone,
      'source_code', 'insurance_renewal', 'created_via', 'automation'));
    update vehicles set insurance_campaign_sent_for = v.insurance_expiry where id = v.vehicle_id;
    v_insurance := v_insurance + 1;
  end loop;

  return jsonb_build_object('service_due', v_service, 'insurance_renewal', v_insurance);
end $$;

-- ---------------------------------------------------------------------
-- Purchase anniversaries due today, for companies that have configured a
-- template (see anniversary_template above). Sending the WhatsApp
-- message is an HTTP call, so it happens in the cron route; this just
-- lists who's due and gives it a function to mark them sent with.
-- ---------------------------------------------------------------------
create or replace function due_anniversaries() returns table (
  vehicle_id uuid, company_id uuid, company_code text, phone text, name text,
  template text, years int
)
language sql stable security definer set search_path = public as $$
  select vh.id, vh.sold_by_company_id, co.code, c.phone, c.full_name,
    s.anniversary_template, extract(year from age(current_date, vh.sale_date))::int
  from vehicles vh
  join companies co on co.id = vh.sold_by_company_id
  join ai_settings s on s.company_id = vh.sold_by_company_id
  join customers c on c.id = vh.customer_id
  where vh.sale_date is not null and s.anniversary_template is not null
    and extract(month from vh.sale_date) = extract(month from current_date)
    and extract(day from vh.sale_date) = extract(day from current_date)
    and extract(year from age(current_date, vh.sale_date)) >= 1
    and vh.anniversary_sent_year is distinct from extract(year from current_date)::int
$$;

create or replace function mark_anniversary_sent(p_vehicle uuid) returns void
language sql security definer set search_path = public as $$
  update vehicles set anniversary_sent_year = extract(year from current_date)::int where id = p_vehicle
$$;

-- ---------------------------------------------------------------------
-- Daily digest: yesterday's numbers, to every admin of the company
-- (company_admin there, plus every group_admin).
-- ---------------------------------------------------------------------
create or replace function send_daily_digest() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  co record;
  v_created int; v_ai int; v_handoffs int; v_won int;
  v_yesterday date := ist_day(now()) - 1;
  v_body text;
  p record;
  v_sent int := 0;
begin
  for co in select id, name from companies loop
    select coalesce(sum(created), 0), coalesce(sum(created_by_ai), 0),
           coalesce(sum(handoffs), 0), coalesce(sum(won), 0)
      into v_created, v_ai, v_handoffs, v_won
    from lead_daily_stats where company_id = co.id and day = v_yesterday;

    if v_created = 0 and v_handoffs = 0 then continue; end if;

    v_body := v_created || ' new leads (' || v_ai || ' AI-first), ' ||
              v_handoffs || ' handed to a person, ' || v_won || ' won';

    for p in
      select id from profiles
      where active and (role = 'group_admin' or (role = 'company_admin' and company_id = co.id))
    loop
      perform notify(p.id, co.name || ': yesterday''s leads', v_body, '/crm');
      v_sent := v_sent + 1;
    end loop;
  end loop;
  return jsonb_build_object('notified', v_sent);
end $$;

revoke execute on function escalate_leads() from public, anon, authenticated;
revoke execute on function generate_due_campaign_leads() from public, anon, authenticated;
revoke execute on function due_anniversaries() from public, anon, authenticated;
revoke execute on function mark_anniversary_sent(uuid) from public, anon, authenticated;
revoke execute on function send_daily_digest() from public, anon, authenticated;
grant execute on function escalate_leads() to service_role;
grant execute on function generate_due_campaign_leads() to service_role;
grant execute on function due_anniversaries() to service_role;
grant execute on function mark_anniversary_sent(uuid) to service_role;
grant execute on function send_daily_digest() to service_role;
