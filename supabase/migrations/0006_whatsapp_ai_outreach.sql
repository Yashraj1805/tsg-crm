-- =====================================================================
-- AI-initiated WhatsApp outreach: a new AI-handled lead gets an opening
-- template automatically (customers won't message first, so the
-- reactive qualification in the webhook never got a chance to run), a
-- nudge if they don't reply, and a final attempt before handing the
-- lead to a person. Each step only runs once a template is configured
-- for it (Settings -> AI) -- same "off until configured" pattern as the
-- anniversary offer, never a guessed template name.
-- =====================================================================

alter table ai_settings
  add column whatsapp_opening_template text,
  add column whatsapp_nudge_template text,
  add column whatsapp_nudge_after_hours int not null default 24 check (whatsapp_nudge_after_hours > 0),
  add column whatsapp_final_template text,
  add column whatsapp_final_after_hours int not null default 48 check (whatsapp_final_after_hours > 0);

-- Leads due for the next step of the sequence (or 'escalate', meaning
-- the sequence is exhausted and a person should take over). Driven
-- entirely by what's already on the timeline -- the latest outbound
-- whatsapp activity's outcome tag (opening_sent / nudge_sent /
-- final_sent) and whether the customer has replied since -- so no
-- separate state needs to be tracked on the lead itself.
create or replace function due_whatsapp_outreach() returns table (
  lead_id uuid, company_code text, phone text, name text, step text, template text
)
language sql stable security definer set search_path = public as $$
  with last_out as (
    select distinct on (a.lead_id) a.lead_id, a.outcome as step, a.occurred_at
    from activities a
    where a.kind = 'whatsapp' and a.direction = 'outbound'
      and a.outcome in ('opening_sent', 'nudge_sent', 'final_sent')
    order by a.lead_id, a.occurred_at desc
  ),
  last_in as (
    select distinct on (a.lead_id) a.lead_id, a.occurred_at
    from activities a
    where a.kind = 'whatsapp' and a.direction = 'inbound'
    order by a.lead_id, a.occurred_at desc
  ),
  candidates as (
    select l.id as lead_id, co.code as company_code, c.phone, c.full_name as name,
      lo.step as last_step, lo.occurred_at as last_step_at,
      s.whatsapp_opening_template, s.whatsapp_nudge_template, s.whatsapp_nudge_after_hours,
      s.whatsapp_final_template, s.whatsapp_final_after_hours
    from leads l
    join companies co on co.id = l.company_id
    join ai_settings s on s.company_id = l.company_id
    join customers c on c.id = l.customer_id
    left join last_out lo on lo.lead_id = l.id
    left join last_in li on li.lead_id = l.id
    where l.stage_category = 'open'
      and l.handler in ('ai_caller', 'ai_chatbot')
      and not l.needs_human
      and s.whatsapp_opening_template is not null
      -- no reply since our last message (or ever, if we haven't sent yet)
      and (li.occurred_at is null or lo.occurred_at is null or li.occurred_at < lo.occurred_at)
  )
  select lead_id, company_code, phone, name,
    case
      when last_step is null then 'opening'
      when last_step = 'opening_sent' and whatsapp_nudge_template is not null
        and now() - last_step_at > make_interval(hours => whatsapp_nudge_after_hours) then 'nudge'
      when last_step = 'nudge_sent' and whatsapp_final_template is not null
        and now() - last_step_at > make_interval(hours => whatsapp_final_after_hours) then 'final'
      when last_step = 'final_sent'
        and now() - last_step_at > make_interval(hours => whatsapp_final_after_hours) then 'escalate'
    end as step,
    case
      when last_step is null then whatsapp_opening_template
      when last_step = 'opening_sent' then whatsapp_nudge_template
      when last_step = 'nudge_sent' then whatsapp_final_template
    end as template
  from candidates
  where case
      when last_step is null then true
      when last_step = 'opening_sent' then whatsapp_nudge_template is not null and now() - last_step_at > make_interval(hours => whatsapp_nudge_after_hours)
      when last_step = 'nudge_sent' then whatsapp_final_template is not null and now() - last_step_at > make_interval(hours => whatsapp_final_after_hours)
      when last_step = 'final_sent' then now() - last_step_at > make_interval(hours => whatsapp_final_after_hours)
      else false
    end
$$;

-- Logs a sent step (service role only -- the HTTP send itself happens
-- in the cron route, this just records it the same way any other
-- WhatsApp send is logged).
create or replace function log_whatsapp_outreach(p_lead uuid, p_step text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare l leads%rowtype;
begin
  if p_step not in ('opening_sent', 'nudge_sent', 'final_sent') then
    raise exception 'Not an outreach step';
  end if;
  select * into l from leads where id = p_lead;
  if not found then raise exception 'Lead not found'; end if;
  insert into activities (lead_id, customer_id, company_id, kind, direction, actor_type, provider, outcome, body)
  values (p_lead, l.customer_id, l.company_id, 'whatsapp', 'outbound', 'ai_chatbot', 'own_whatsapp', p_step, p_body);
end $$;

revoke execute on function due_whatsapp_outreach() from public, anon, authenticated;
revoke execute on function log_whatsapp_outreach(uuid, text, text) from public, anon, authenticated;
grant execute on function due_whatsapp_outreach() to service_role;
grant execute on function log_whatsapp_outreach(uuid, text, text) to service_role;
