-- =====================================================================
-- TSG CRM — AI automation layer
--
--   * ai_settings (table in 0001): access rules and a row per company.
--   * knowledge_items: what the AI is allowed to tell customers — prices,
--     offers, finance schemes, service packages, FAQs — and guardrails
--     (what it must never promise). Chatbot and callers answer from this,
--     never from memory.
--   * Lead score 0-100, recomputed on every write from the lead's own
--     signals, so lists can be worked hottest-first.
-- =====================================================================

alter table ai_settings enable row level security;

create policy ai_settings_read on ai_settings for select to authenticated
  using ((select is_group_admin()) or company_id = (select my_company()));
create policy ai_settings_admin on ai_settings for update to authenticated
  using (can_admin_company(company_id)) with check (can_admin_company(company_id));

insert into ai_settings (company_id) select id from companies on conflict do nothing;

create or replace function companies_ai_settings() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into ai_settings (company_id) values (new.id) on conflict do nothing;
  return null;
end $$;

create trigger companies_ai_settings after insert on companies
  for each row execute function companies_ai_settings();

create or replace function ai_settings_touch() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create trigger ai_settings_touch before update on ai_settings
  for each row execute function ai_settings_touch();

-- ---------------------------------------------------------------------
-- Knowledge base
-- ---------------------------------------------------------------------
create table knowledge_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies on delete cascade,
  kind text not null check (kind in (
    'price', 'offer', 'finance', 'service', 'insurance', 'faq', 'guardrail', 'script')),
  title text not null,
  body text not null,
  model_id uuid references vehicle_models on delete set null,
  -- Structured values the AI may quote, e.g. {"ex_showroom": 1100000, "on_road": 1290000}
  data jsonb not null default '{}',
  valid_until date,
  active boolean not null default true,
  sort int not null default 0,
  updated_at timestamptz not null default now()
);
create index knowledge_items_company_idx on knowledge_items (company_id, kind) where active;

alter table knowledge_items enable row level security;
create policy knowledge_read on knowledge_items for select to authenticated
  using ((select is_group_admin()) or company_id = (select my_company()));
create policy knowledge_admin on knowledge_items for all to authenticated
  using (can_admin_company(company_id)) with check (can_admin_company(company_id));

create trigger knowledge_items_touch before update on knowledge_items
  for each row execute function ai_settings_touch();

-- ---------------------------------------------------------------------
-- Lead score
-- ---------------------------------------------------------------------
-- A transparent points system rather than a black box, so a manager can
-- see why a lead is at the top. Replace with a trained model once there
-- is enough history; the column and the ordering stay the same.
create or replace function compute_lead_score(l leads) returns smallint
language plpgsql stable set search_path = public as $$
declare
  s int;
  v_handoff boolean;
  v_src text;
begin
  if l.stage_category = 'won' then return 100; end if;
  if l.stage_category <> 'open' then return 0; end if;

  s := case l.temperature when 'hot' then 45 when 'warm' then 28 when 'cold' then 10 else 18 end;
  if coalesce(l.test_drive_requested, false) then s := s + 15; end if;
  if l.budget is not null then s := s + 8; end if;
  if l.interest_model_id is not null then s := s + 6; end if;
  if l.exchange_required is not null or l.finance_required is not null then s := s + 4; end if;
  if l.enquiry_count > 1 then s := s + least(10, (l.enquiry_count - 1) * 5); end if;
  -- Reached and talking, versus ringing out again and again.
  if l.first_response_at is not null and l.attempts = 0 then s := s + 6; end if;
  s := s - greatest(0, l.attempts - 1) * 6;

  select is_handoff into v_handoff from stages where id = l.stage_id;
  if coalesce(v_handoff, false) then s := s + 12; end if;
  select code into v_src from lead_sources where id = l.source_id;
  if v_src in ('walk_in', 'referral', 'repeat_customer') then s := s + 8; end if;

  return greatest(0, least(100, s));
end $$;

-- Named to sort after leads_before_write, so stage_category is already set.
create or replace function leads_score() returns trigger
language plpgsql set search_path = public as $$
begin
  new.score := compute_lead_score(new);
  return new;
end $$;

create trigger leads_score before insert or update on leads
  for each row execute function leads_score();

create index leads_score_idx on leads (company_id, score desc, created_at desc) where stage_category = 'open';

update leads set score = compute_lead_score(leads);
