-- =====================================================================
-- Bulk import must not feed the AI autopilot or the human pool
--
-- create_or_merge_lead treats every service-role call the same way a
-- live enquiry is treated: AI-first pipelines hand the lead straight to
-- their agent with next_followup_at = now(), and a plain pipeline
-- round-robins it to a human with a "First call" task + notification.
-- That's correct for a webhook (a real person just enquired) but wrong
-- for a bulk historical import (scripts/import-bitrix-*.mjs) -- there,
-- thousands of rows are old Bitrix deals, most already closed there,
-- being backfilled for history/reporting, not live enquiries. Found
-- while importing HH's Service/Insurance/Exchange/Capture categories:
-- every one of the ~29k imported leads got handler='ai_caller' with an
-- immediately-due follow-up, because all four of HH's pipelines share a
-- default AI agent. No real call went out (confirmed via the activities
-- table) only because live Qcall dispatch isn't connected yet -- but the
-- moment it is, or whenever the demo-mode autopilot cron ticks, it would
-- have started "calling" thousands of already-resolved customers.
--
-- Fix: an explicit skip_ai_routing flag (service-role only) that creates
-- the lead unrouted -- handler stays 'human', no AI agent, no pool
-- assignment, no task, no notification, no auto-scheduled follow-up --
-- so imported leads sit as plain historical records a person opens into
-- deliberately, not autopilot targets. An explicit owner_id is still
-- honored if the import happens to supply one.
-- =====================================================================

create or replace function create_or_merge_lead(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_service boolean := is_service();
  v_bulk boolean;
  v_company uuid;
  v_pipeline pipelines%rowtype;
  v_stage uuid;
  v_phone text;
  v_customer uuid;
  v_vehicle uuid;
  v_source uuid;
  v_branch uuid;
  v_model uuid;
  v_existing leads%rowtype;
  v_lead leads%rowtype;
  v_owner uuid;
  v_handler actor_type := 'human';
  v_ai uuid;
  v_via actor_type;
  v_temp lead_temperature := nullif(p->>'temperature', '')::lead_temperature;
  v_reg text := normalize_reg_no(p->>'registration_no');
begin
  v_bulk := v_service and coalesce((p->>'skip_ai_routing')::boolean, false);

  if v_uid is null and not v_service then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not v_service and not can_work_leads() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  -- Company
  v_company := coalesce(
    nullif(p->>'company_id', '')::uuid,
    (select id from companies where code = upper(p->>'company_code')));
  if v_company is null then raise exception 'Unknown company'; end if;
  if not v_service and not is_group_admin() and v_company is distinct from my_company() then
    raise exception 'You cannot create leads for another company' using errcode = '42501';
  end if;

  -- Pipeline: explicit, else the first active one of the requested kind.
  select * into v_pipeline from pipelines
  where company_id = v_company and active
    and (case when nullif(p->>'pipeline_id', '') is not null then id = (p->>'pipeline_id')::uuid
              else kind = coalesce(nullif(p->>'pipeline_kind', ''), 'new_car')::pipeline_kind end)
  order by sort limit 1;
  if not found then raise exception 'No matching pipeline for this company'; end if;

  v_phone := normalize_phone(p->>'phone');
  if v_phone is null then raise exception 'A valid phone number is required'; end if;

  -- Customer (shared across the group): keep what we know, fill gaps.
  insert into customers (full_name, phone, email, city, alt_phone)
  values (nullif(trim(p->>'name'), ''), v_phone, nullif(trim(p->>'email'), ''),
          nullif(trim(p->>'city'), ''), normalize_phone(p->>'alt_phone'))
  on conflict (phone) do update set
    full_name = coalesce(customers.full_name, excluded.full_name),
    email = coalesce(customers.email, excluded.email),
    city = coalesce(customers.city, excluded.city),
    alt_phone = coalesce(customers.alt_phone, excluded.alt_phone)
  returning id into v_customer;

  insert into customer_companies (customer_id, company_id) values (v_customer, v_company)
  on conflict do nothing;

  if v_reg is not null then
    insert into vehicles (customer_id, registration_no, make, model)
    values (v_customer, v_reg, nullif(p->>'vehicle_make', ''), nullif(p->>'vehicle_model', ''))
    on conflict (registration_no) do update set
      customer_id = coalesce(vehicles.customer_id, excluded.customer_id),
      make = coalesce(vehicles.make, excluded.make),
      model = coalesce(vehicles.model, excluded.model)
    returning id into v_vehicle;
  end if;

  v_source := coalesce(
    (select id from lead_sources where company_id = v_company and id = nullif(p->>'source_id', '')::uuid),
    (select id from lead_sources where company_id = v_company and code = lower(p->>'source_code')),
    (select id from lead_sources where company_id = v_company and lower(name) = lower(p->>'source_name')));

  v_branch := coalesce(
    (select id from branches where company_id = v_company and id = nullif(p->>'branch_id', '')::uuid),
    (select id from branches where company_id = v_company and lower(name) = lower(p->>'branch_name')));

  v_model := coalesce(
    (select id from vehicle_models where id = nullif(p->>'model_id', '')::uuid
       and (company_id = v_company or company_id is null)),
    (select id from vehicle_models where lower(model) = lower(p->>'model_name')
       and (company_id = v_company or company_id is null)
     order by company_id nulls last limit 1));

  -- Duplicate: the customer already has an open lead in this pipeline.
  -- Retried once because two webhooks for the same person can race past
  -- the check; the unique index catches the loser.
  for attempt in 1 .. 2 loop
    select * into v_existing from leads
    where customer_id = v_customer and pipeline_id = v_pipeline.id and stage_category = 'open'
    for update;

    if found then
      update leads set
        enquiry_count = enquiry_count + 1,
        last_activity_at = now(),
        temperature = case
          when v_temp = 'hot' or temperature = 'hot' then 'hot'::lead_temperature
          else coalesce(temperature, v_temp) end,
        vehicle_id = coalesce(vehicle_id, v_vehicle),
        interest_model_id = coalesce(v_model, interest_model_id),
        -- A fresh enquiry is a reason to get back to them now -- but not
        -- for a bulk re-import of the same historical deal.
        next_followup_at = case when not v_bulk and handler <> 'human' and not needs_human then now() else next_followup_at end
      where id = v_existing.id;

      insert into activities (lead_id, customer_id, company_id, kind, direction, actor_type, actor_id, body, meta)
      values (v_existing.id, v_customer, v_company, 'enquiry', 'inbound',
              case when v_service then coalesce(nullif(p->>'created_via', ''), 'integration')::actor_type else 'human' end,
              v_uid, 'Repeat enquiry',
              jsonb_build_object('source_id', v_source, 'campaign', p->>'campaign', 'form_name', p->>'form_name'));

      perform bump_stat(ist_day(now()), v_company, v_pipeline.id, v_source, 'duplicates');
      return jsonb_build_object('lead_id', v_existing.id, 'lead_no', v_existing.lead_no, 'duplicate', true);
    end if;

    select id into v_stage from stages
    where pipeline_id = v_pipeline.id and category = 'open'
    order by sort limit 1;

    -- Routing. Manual entry with an owner keeps it with that person; an
    -- AI-first pipeline hands it to its agent; otherwise round-robin.
    -- A bulk import stays unrouted (human, unowned) unless it explicitly
    -- supplied an owner -- it should never be picked up by the autopilot
    -- or the pool, since it's backfilled history, not a live enquiry.
    v_owner := null; v_ai := null; v_handler := 'human';
    if v_bulk then
      v_owner := nullif(p->>'owner_id', '')::uuid;
    elsif not v_service and nullif(p->>'owner_id', '') is not null then
      v_owner := (p->>'owner_id')::uuid;
      if v_owner <> v_uid and lead_scope() = 'own' then
        raise exception 'You can only assign leads to yourself' using errcode = '42501';
      end if;
    elsif v_pipeline.default_ai_agent_id is not null then
      select id, kind into v_ai, v_handler from ai_agents
      where id = v_pipeline.default_ai_agent_id and active;
      if v_ai is null then v_handler := 'human'; end if;
    end if;

    v_via := case when v_service then coalesce(nullif(p->>'created_via', ''), 'integration')::actor_type
                  else 'human' end;

    begin
      insert into leads (
        lead_no, company_id, branch_id, pipeline_id, stage_id, customer_id, vehicle_id,
        source_id, campaign, form_name, external_ref, temperature, interest_model_id,
        interest_variant, budget, exchange_required, finance_required, insurance_required,
        test_drive_requested, purchase_timeline, remarks, custom,
        handler, ai_agent_id, owner_id, next_followup_at, created_by, created_via)
      values (
        next_lead_no(v_company), v_company, v_branch, v_pipeline.id, v_stage, v_customer, v_vehicle,
        v_source, nullif(p->>'campaign', ''), nullif(p->>'form_name', ''), nullif(p->>'external_ref', ''),
        v_temp, v_model, nullif(p->>'variant', ''), nullif(p->>'budget', '')::numeric,
        (p->>'exchange_required')::boolean, (p->>'finance_required')::boolean,
        (p->>'insurance_required')::boolean, (p->>'test_drive_requested')::boolean,
        nullif(p->>'purchase_timeline', ''), nullif(p->>'remarks', ''),
        coalesce(p->'custom', '{}'),
        v_handler, v_ai, v_owner,
        case when v_bulk then null
             else now() + make_interval(mins => case when v_ai is not null then 0 else v_pipeline.first_response_minutes end)
        end,
        v_uid, v_via)
      returning * into v_lead;
      exit;
    exception when unique_violation then
      if attempt = 2 then raise; end if;
    end;
  end loop;

  insert into activities (lead_id, customer_id, company_id, kind, direction, actor_type, actor_id, body, meta)
  values (v_lead.id, v_customer, v_company, 'enquiry', 'inbound', v_via, v_uid, 'Lead created',
          jsonb_build_object('source_id', v_source, 'campaign', p->>'campaign', 'form_name', p->>'form_name'));

  perform run_automation(v_lead.id, 'lead_created');

  -- Nobody is working it: no AI agent, no owner from the form or a rule.
  -- Skipped for a bulk import -- it should sit unassigned, not spawn a
  -- "First call" task and a notification for every one of thousands of
  -- historical rows.
  select * into v_lead from leads where id = v_lead.id;
  if not v_bulk and v_lead.handler = 'human' and v_lead.owner_id is null then
    v_owner := pick_pool_member(pool_for_lead(v_lead));
    if v_owner is not null then
      update leads set owner_id = v_owner where id = v_lead.id;
      insert into tasks (company_id, lead_id, title, kind, due_at, assignee_id, created_via)
      values (v_company, v_lead.id, 'First call', 'call',
              now() + make_interval(mins => v_pipeline.first_response_minutes), v_owner, 'system');
      perform notify(v_owner, 'New lead ' || v_lead.lead_no, null, '/crm/leads/' || v_lead.id);
    end if;
  end if;

  return jsonb_build_object('lead_id', v_lead.id, 'lead_no', v_lead.lead_no, 'duplicate', false);
end $$;
