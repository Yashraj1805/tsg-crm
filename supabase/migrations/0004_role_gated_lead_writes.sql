-- =====================================================================
-- Role-gated lead writes
--
-- log_lead_activity, move_lead_stage, take_over_lead, release_lead_to_ai,
-- assign_lead and create_or_merge_lead's manual-entry path only checked
-- whether the lead was *visible* (assert_can_see_lead / lead_scope()),
-- never whether the caller's role is meant to write at all. Viewer,
-- accounts and marketing are "read-focused" roles by design
-- (docs/BLUEPRINT.md §6) but, since these are plain RPCs reachable from
-- the browser's own Supabase client, any of them could call these
-- functions directly and write to leads -- the UI simply hides the
-- buttons from them, which isn't real enforcement. Same gap on the
-- leads table's own update policy, which only checked visibility.
--
-- can_work_leads() mirrors worksLeads() in src/lib/roles.ts.
-- =====================================================================

create or replace function can_work_leads() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select my_role()) not in ('viewer', 'accounts', 'marketing'), false)
$$;

-- ---------------------------------------------------------------------
create or replace function create_or_merge_lead(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_service boolean := is_service();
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
        -- A fresh enquiry is a reason to get back to them now.
        next_followup_at = case when handler <> 'human' and not needs_human then now() else next_followup_at end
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
    v_owner := null; v_ai := null; v_handler := 'human';
    if not v_service and nullif(p->>'owner_id', '') is not null then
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
        now() + make_interval(mins => case when v_ai is not null then 0 else v_pipeline.first_response_minutes end),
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
  select * into v_lead from leads where id = v_lead.id;
  if v_lead.handler = 'human' and v_lead.owner_id is null then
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

-- ---------------------------------------------------------------------
create or replace function log_lead_activity(
  p_lead uuid, p_kind activity_kind, p_outcome text default null, p_body text default null,
  p_next_followup timestamptz default null, p_temperature lead_temperature default null
) returns void language plpgsql security definer set search_path = public as $$
declare l leads%rowtype := assert_can_see_lead(p_lead);
begin
  if not can_work_leads() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_kind not in ('call', 'whatsapp', 'sms', 'email', 'note', 'visit', 'test_drive') then
    raise exception 'Not an activity a person can log';
  end if;
  insert into activities (lead_id, customer_id, company_id, kind, direction, actor_type, actor_id, outcome, body)
  values (p_lead, l.customer_id, l.company_id, p_kind,
          case when p_kind in ('call', 'whatsapp', 'sms', 'email') then 'outbound' end,
          'human', auth.uid(), nullif(p_outcome, ''), nullif(p_body, ''));
  update leads set
    last_activity_at = now(),
    first_response_at = coalesce(first_response_at, now()),
    next_followup_at = coalesce(p_next_followup, next_followup_at),
    temperature = coalesce(p_temperature, temperature),
    needs_human = case when p_kind <> 'note' then false else needs_human end
  where id = p_lead;
end $$;

-- ---------------------------------------------------------------------
create or replace function move_lead_stage(
  p_lead uuid, p_stage uuid, p_reason uuid default null, p_note text default null
) returns void language plpgsql security definer set search_path = public as $$
declare
  l leads%rowtype := assert_can_see_lead(p_lead);
  v_from text;
  v_to text;
begin
  if not can_work_leads() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select name into v_from from stages where id = l.stage_id;
  select name into v_to from stages where id = p_stage;
  update leads set stage_id = p_stage, stage_reason_id = p_reason, last_activity_at = now()
  where id = p_lead;
  insert into activities (lead_id, customer_id, company_id, kind, actor_type, actor_id, body, meta)
  values (p_lead, l.customer_id, l.company_id, 'stage_change', 'human', auth.uid(),
          coalesce(p_note, v_from || ' → ' || v_to),
          jsonb_build_object('from', v_from, 'to', v_to, 'reason_id', p_reason));
  perform run_automation(p_lead, 'stage_changed');
end $$;

-- ---------------------------------------------------------------------
create or replace function take_over_lead(p_lead uuid) returns void
language plpgsql security definer set search_path = public as $$
declare l leads%rowtype := assert_can_see_lead(p_lead);
begin
  if not can_work_leads() then raise exception 'Not allowed' using errcode = '42501'; end if;
  update leads set owner_id = auth.uid(), handler = 'human', needs_human = false
  where id = p_lead;
  insert into activities (lead_id, customer_id, company_id, kind, actor_type, actor_id, body)
  values (p_lead, l.customer_id, l.company_id, 'assignment', 'human', auth.uid(), 'Taken over');
end $$;

-- ---------------------------------------------------------------------
create or replace function release_lead_to_ai(p_lead uuid, p_followup timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  l leads%rowtype := assert_can_see_lead(p_lead);
  v_ai uuid;
  v_kind actor_type;
begin
  if not can_work_leads() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select a.id, a.kind into v_ai, v_kind
  from pipelines pl join ai_agents a on a.id = pl.default_ai_agent_id and a.active
  where pl.id = l.pipeline_id;
  if v_ai is null then raise exception 'This pipeline has no AI agent configured'; end if;
  update leads set handler = v_kind, ai_agent_id = v_ai, needs_human = false,
    next_followup_at = coalesce(p_followup, now())
  where id = p_lead;
  insert into activities (lead_id, customer_id, company_id, kind, actor_type, actor_id, body)
  values (p_lead, l.customer_id, l.company_id, 'assignment', 'human', auth.uid(), 'Released to AI');
end $$;

-- ---------------------------------------------------------------------
create or replace function assign_lead(p_lead uuid, p_owner uuid) returns void
language plpgsql security definer set search_path = public as $$
declare l leads%rowtype := assert_can_see_lead(p_lead);
begin
  if not can_work_leads() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if lead_scope() = 'own' and p_owner is distinct from auth.uid() then
    raise exception 'You can only assign leads to yourself' using errcode = '42501';
  end if;
  if not exists (select 1 from profiles where id = p_owner and company_id = l.company_id and active) then
    raise exception 'That person is not in this company';
  end if;
  update leads set owner_id = p_owner, handler = 'human' where id = p_lead;
  insert into activities (lead_id, customer_id, company_id, kind, actor_type, actor_id, meta)
  values (p_lead, l.customer_id, l.company_id, 'assignment', 'human', auth.uid(),
          jsonb_build_object('owner_id', p_owner));
  perform notify(p_owner, 'Lead ' || l.lead_no || ' assigned to you', null, '/crm/leads/' || p_lead);
end $$;

-- ---------------------------------------------------------------------
-- Editing a lead's plain fields (interest, budget, remarks...) directly
-- needs the same role gate as the RPCs above.
drop policy if exists leads_update on leads;
create policy leads_update on leads for update to authenticated
  using (can_see_lead(company_id, branch_id, owner_id) and can_work_leads())
  with check (can_see_lead(company_id, branch_id, owner_id) and can_work_leads());
