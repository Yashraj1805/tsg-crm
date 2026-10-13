-- =====================================================================
-- TSG CRM — core schema
--
-- One database for the whole group: Galaxy Toyota (GT), Hans Hyundai (HH)
-- and Autocar Repair (ACR). Every business row carries company_id and Row
-- Level Security keeps each company's staff inside their own company; the
-- group admin sees all three.
--
-- Built AI-first: a lead is worked by an AI agent (chatbot or AI caller)
-- until something needs a person, then it is handed off. Who did what is
-- recorded on every activity as actor_type, so reports can show how much the
-- AI handled and how much needed a human.
--
-- Sized for ~10 lakh new leads a month across the group:
--   * activities (the largest table, append-only) is partitioned by month;
--   * dashboards read lead_daily_stats, maintained by triggers, instead of
--     counting the leads table;
--   * every list the app shows has an index that matches its filter + order,
--     and the app pages with keyset pagination, never offset.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------
create type app_role as enum (
  'group_admin',        -- TSG management: all three companies
  'company_admin',      -- runs one company: staff, pipelines, rules
  'sales_manager',      -- a branch (or the company when no branch is set)
  'team_lead',          -- own leads + their team's
  'sales_consultant',   -- DSE / SO
  'telecaller',         -- CRE / TME
  'service_advisor',
  'technician',
  'insurance_executive',
  'finance_executive',
  'evaluator',          -- used-car evaluation
  'accounts',
  'marketing',          -- reads the whole company: sources, campaigns
  'viewer'
);

-- Who performed an action. Humans are profiles; everything else is an AI
-- agent, a rule, or an external system.
create type actor_type as enum (
  'human', 'ai_chatbot', 'ai_caller', 'automation', 'integration', 'system'
);

create type pipeline_kind as enum (
  'new_car', 'used_car', 'finance', 'accessories', 'service',
  'insurance', 'bodyshop', 'b2b', 'other'
);

-- What a stage means, whatever the company calls it.
create type stage_category as enum ('open', 'won', 'lost', 'junk');

create type lead_temperature as enum ('hot', 'warm', 'cold');

create type branch_kind as enum (
  'showroom', 'workshop', 'bodyshop', 'insurance_desk', 'used_car', 'head_office'
);

create type activity_kind as enum (
  'enquiry', 'call', 'whatsapp', 'sms', 'email', 'note', 'stage_change',
  'assignment', 'handoff', 'ai_summary', 'task', 'visit', 'test_drive', 'system'
);

create type task_status as enum ('open', 'done', 'cancelled');

create type intake_status as enum ('pending', 'done', 'duplicate', 'failed');

create type ai_provider as enum (
  'rootle', 'qcall', 'mcubes', 'cloud_connect',
  'own_chatbot', 'own_whatsapp', 'internal', 'other'
);

-- ---------------------------------------------------------------------
-- Organisation
-- ---------------------------------------------------------------------
create table companies (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z]{2,5}$'),
  name text not null,
  brand text,                       -- Toyota / Hyundai / Multi-brand
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table branches (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies on delete cascade,
  name text not null,
  kind branch_kind not null,
  city text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (company_id, name)
);

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  username text not null,
  full_name text not null,
  email text,
  phone text,
  role app_role not null default 'viewer',
  company_id uuid references companies,
  branch_id uuid references branches,
  manager_id uuid references profiles,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  -- Only the group admin floats above the companies.
  constraint profiles_company_required
    check (role = 'group_admin' or company_id is not null)
);
create unique index profiles_username_key on profiles (lower(username));
create index profiles_company_idx on profiles (company_id, role) where active;
create index profiles_manager_idx on profiles (manager_id) where manager_id is not null;

-- ---------------------------------------------------------------------
-- Who is asking — helpers used by every policy.
--
-- SECURITY DEFINER so they can read profiles without tripping profiles' own
-- policy. Policies call them as (select fn()) so Postgres evaluates them once
-- per statement rather than once per row.
-- ---------------------------------------------------------------------
create or replace function my_role() returns app_role
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and active
$$;

create or replace function my_company() returns uuid
language sql stable security definer set search_path = public as $$
  select company_id from profiles where id = auth.uid() and active
$$;

create or replace function my_branch() returns uuid
language sql stable security definer set search_path = public as $$
  select branch_id from profiles where id = auth.uid() and active
$$;

create or replace function is_group_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'group_admin' from profiles where id = auth.uid() and active), false)
$$;

-- How much of their company's lead book a person may see.
--   company — every lead in the company
--   branch  — every lead in their branch
--   team    — their own and their direct reports'
--   own     — only leads they own
create or replace function lead_scope() returns text
language sql stable security definer set search_path = public as $$
  select case
    when p.role in ('group_admin', 'company_admin', 'marketing', 'viewer', 'accounts') then 'company'
    when p.role = 'sales_manager' and p.branch_id is null then 'company'
    when p.role = 'sales_manager' then 'branch'
    when p.role = 'team_lead' then 'team'
    else 'own'
  end
  from profiles p where p.id = auth.uid() and p.active
$$;

create or replace function my_team_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') || auth.uid()
  from profiles where manager_id = auth.uid() and active
$$;

create or replace function can_admin_company(p_company uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles p
    where p.id = auth.uid() and p.active
      and (p.role = 'group_admin' or (p.role = 'company_admin' and p.company_id = p_company))
  )
$$;

-- Plain SQL, not SECURITY DEFINER, so the planner can inline it into the
-- leads policy.
create or replace function can_see_lead(p_company uuid, p_branch uuid, p_owner uuid)
returns boolean language sql stable as $$
  select (select is_group_admin())
    or (
      p_company = (select my_company())
      and (
        (select lead_scope()) = 'company'
        or ((select lead_scope()) = 'branch' and p_branch = (select my_branch()))
        or p_owner = (select auth.uid())
        or ((select lead_scope()) = 'team' and p_owner = any (coalesce((select my_team_ids()), '{}')))
      )
    )
$$;

-- Called by service-role code paths (intake, AI webhooks). auth.role() is
-- the JWT role PostgREST sets; it is 'service_role' only for the secret key.
create or replace function is_service() returns boolean
language sql stable as $$
  select coalesce(auth.role(), '') = 'service_role'
$$;

-- ---------------------------------------------------------------------
-- Configuration (per company, edited by company admins)
-- ---------------------------------------------------------------------
create table lead_sources (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies on delete cascade,
  code text not null check (code ~ '^[a-z0-9_]+$'),  -- what intake payloads send
  name text not null,
  channel text not null default 'other' check (channel in (
    'telephony', 'whatsapp', 'chatbot', 'digital', 'portal', 'oem',
    'offline', 'referral', 'event', 'import', 'other')),
  active boolean not null default true,
  sort int not null default 0,
  unique (company_id, code),
  unique (company_id, name)
);

-- An AI that works leads: a chatbot, an AI calling agent, the WhatsApp bot.
create table ai_agents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies on delete cascade,  -- null = group-wide
  name text not null,
  provider ai_provider not null,
  kind actor_type not null check (kind in ('ai_chatbot', 'ai_caller')),
  active boolean not null default true,
  config jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- What the AI may do on its own, per company. One row per company.
create table ai_settings (
  company_id uuid primary key references companies on delete cascade,
  -- The CRM runs AI call rounds by itself (in demo: simulated calls).
  autopilot_enabled boolean not null default false,
  -- Outbound calls only inside this window, IST. TRAI allows 09:00-21:00.
  calling_start time not null default '10:00',
  calling_end time not null default '20:00',
  round_size int not null default 50 check (round_size between 1 and 1000),
  -- May the AI close a lead as junk (wrong number, spam) without a person?
  ai_may_close_junk boolean not null default true,
  -- May it close as lost (not interested, bought elsewhere)? Off by default:
  -- a person confirms before a buyer is written off.
  ai_may_close_lost boolean not null default false,
  -- A handed-over lead should get a human response within this many minutes.
  handoff_sla_minutes int not null default 15 check (handoff_sla_minutes > 0),
  -- Said at the start of every AI call.
  call_disclosure text not null default 'This call is from TSG and is recorded for quality and training.',
  updated_at timestamptz not null default now(),
  check (calling_start < calling_end),
  check (calling_start >= '09:00' and calling_end <= '21:00')
);

create table pipelines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies on delete cascade,
  kind pipeline_kind not null,
  name text not null,
  sort int not null default 0,
  active boolean not null default true,
  -- AI-first: a new lead goes to this agent before any person sees it.
  default_ai_agent_id uuid references ai_agents on delete set null,
  first_response_minutes int not null default 5 check (first_response_minutes >= 0),
  -- Unreachable attempts before the lead is closed as exhausted.
  max_attempts int not null default 6 check (max_attempts > 0),
  retry_minutes int not null default 240 check (retry_minutes > 0),
  exhausted_stage_name text not null default 'Lost',
  exhausted_reason_label text not null default 'No Response',
  unique (company_id, name)
);

create table stages (
  id uuid primary key default gen_random_uuid(),
  pipeline_id uuid not null references pipelines on delete cascade,
  name text not null,
  category stage_category not null default 'open',
  sort int not null default 0,
  -- Reaching this stage needs a person (test drive, showroom visit...).
  is_handoff boolean not null default false,
  unique (pipeline_id, name)
);
create index stages_pipeline_idx on stages (pipeline_id, sort);

-- One reason list per stage, instead of a separate "X Reason" field per
-- stage as the old CRM had.
create table stage_reasons (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references stages on delete cascade,
  label text not null,
  sort int not null default 0,
  active boolean not null default true,
  unique (stage_id, label)
);

create table vehicle_models (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies on delete cascade,  -- null = any company
  make text not null,
  model text not null,
  segment text,
  fuel_types text[] not null default '{}',
  on_sale boolean not null default true,
  sort int not null default 0
);
create unique index vehicle_models_key
  on vehicle_models (coalesce(company_id, '00000000-0000-0000-0000-000000000000'), lower(make), lower(model));

-- ---------------------------------------------------------------------
-- Customers and vehicles — shared across the group.
--
-- One person is one customer whichever company they came through, so a GT
-- buyer shows up for ACR's workshop and HH's insurance desk. A company sees
-- a customer once it has a link to them (customer_companies).
-- ---------------------------------------------------------------------

-- Indian numbers to +91XXXXXXXXXX; anything else to + and digits. Returns
-- null for something that cannot be a phone number.
create or replace function normalize_phone(p text) returns text
language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
begin
  if d = '' then return null; end if;
  if length(d) = 10 and d ~ '^[6-9]' then return '+91' || d; end if;
  if length(d) = 11 and d ~ '^0[6-9]' then return '+91' || substr(d, 2); end if;
  if length(d) = 12 and d ~ '^91[6-9]' then return '+' || d; end if;
  if length(d) between 8 and 15 and coalesce(p, '') ~ '^\s*(\+|00)' then
    return '+' || regexp_replace(d, '^00', '');
  end if;
  return null;
end $$;

create or replace function normalize_reg_no(p text) returns text
language sql immutable as $$
  select nullif(upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')), '')
$$;

create table customers (
  id uuid primary key default gen_random_uuid(),
  full_name text,
  phone text not null unique check (phone ~ '^\+[0-9]{8,15}$'),
  alt_phone text,
  email text,
  city text,
  pincode text,
  address text,
  preferred_language text,
  whatsapp_opt_in boolean not null default true,
  dnd boolean not null default false,   -- do not call / message
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Lower-cased name for prefix search: the API can filter on a column but
  -- not on lower(full_name), and ilike can't use a btree index.
  name_key text generated always as (lower(full_name)) stored
);
create index customers_name_idx on customers (name_key text_pattern_ops);
create index customers_created_idx on customers (created_at desc, id desc);

create table customer_companies (
  customer_id uuid not null references customers on delete cascade,
  company_id uuid not null references companies on delete cascade,
  first_seen_at timestamptz not null default now(),
  primary key (customer_id, company_id)
);
create index customer_companies_company_idx on customer_companies (company_id, customer_id);

create table vehicles (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references customers on delete set null,
  registration_no text unique,
  vin text unique,
  make text,
  model text,
  variant text,
  fuel text,
  color text,
  mfg_year int,
  sale_date date,
  sold_by_company_id uuid references companies,
  odometer_km int,
  last_service_date date,
  next_service_due date,
  insurance_expiry date,
  created_at timestamptz not null default now()
);
create index vehicles_customer_idx on vehicles (customer_id);
create index vehicles_service_due_idx on vehicles (next_service_due) where next_service_due is not null;
create index vehicles_insurance_due_idx on vehicles (insurance_expiry) where insurance_expiry is not null;

-- ---------------------------------------------------------------------
-- Leads
-- ---------------------------------------------------------------------
create table lead_counters (
  company_id uuid not null references companies on delete cascade,
  period text not null,          -- YYMM
  last_seq int not null default 0,
  primary key (company_id, period)
);

create table leads (
  id uuid primary key default gen_random_uuid(),
  lead_no text not null unique,                -- GT-2610-000123
  company_id uuid not null references companies,
  branch_id uuid references branches,
  pipeline_id uuid not null references pipelines,
  stage_id uuid not null references stages,
  stage_category stage_category not null default 'open',   -- copied from the stage
  stage_reason_id uuid references stage_reasons,
  stage_changed_at timestamptz not null default now(),
  customer_id uuid not null references customers,
  vehicle_id uuid references vehicles,
  source_id uuid references lead_sources,
  campaign text,
  form_name text,
  external_ref text,                            -- id in the source system

  temperature lead_temperature,                 -- null until qualified
  score smallint check (score between 0 and 100),
  interest_model_id uuid references vehicle_models,
  interest_variant text,
  budget numeric(12, 2),
  exchange_required boolean,
  finance_required boolean,
  insurance_required boolean,
  test_drive_requested boolean,
  purchase_timeline text,

  -- Who is working it right now.
  handler actor_type not null default 'human',
  ai_agent_id uuid references ai_agents,
  owner_id uuid references profiles,
  needs_human boolean not null default false,   -- in the handoff queue
  handoff_reason text,
  handoff_at timestamptz,

  attempts int not null default 0,              -- unreachable attempts in a row
  enquiry_count int not null default 1,         -- repeat enquiries merged in
  next_followup_at timestamptz,
  last_activity_at timestamptz,
  first_response_at timestamptz,
  closed_at timestamptz,

  ai_summary text,
  remarks text,
  custom jsonb not null default '{}',

  created_by uuid references profiles,
  created_via actor_type not null default 'human',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One open lead per customer per pipeline: a second enquiry is merged into
-- the first rather than becoming a duplicate for somebody to call twice.
create unique index leads_one_open_per_pipeline
  on leads (customer_id, pipeline_id) where stage_category = 'open';

create index leads_company_created_idx on leads (company_id, created_at desc, id desc);
create index leads_owner_followup_idx on leads (owner_id, next_followup_at) where stage_category = 'open';
create index leads_owner_created_idx on leads (owner_id, created_at desc, id desc);
create index leads_pipeline_stage_idx on leads (pipeline_id, stage_id, created_at desc) where stage_category = 'open';
-- Board: "closed in this stage in the last 30 days".
create index leads_pipeline_closed_idx on leads (pipeline_id, stage_id, stage_changed_at) where stage_category <> 'open';
create index leads_handoff_idx on leads (company_id, handoff_at) where needs_human and stage_category = 'open';
create index leads_ai_queue_idx on leads (next_followup_at) where stage_category = 'open' and handler <> 'human';
create index leads_customer_idx on leads (customer_id);
create index leads_source_idx on leads (company_id, source_id, created_at desc);
create index leads_branch_idx on leads (branch_id, created_at desc) where branch_id is not null;

-- ---------------------------------------------------------------------
-- Activities — every call, message, note, stage change. Partitioned by
-- month: at full volume this is several crore rows a year.
-- ---------------------------------------------------------------------
create sequence activities_id_seq;

create table activities (
  id bigint not null default nextval('activities_id_seq'),
  occurred_at timestamptz not null default now(),
  lead_id uuid references leads on delete cascade,
  customer_id uuid references customers on delete cascade,
  company_id uuid not null references companies,
  kind activity_kind not null,
  direction text check (direction in ('inbound', 'outbound')),
  actor_type actor_type not null default 'human',
  actor_id uuid references profiles,
  ai_agent_id uuid references ai_agents,
  provider ai_provider,
  outcome text,
  duration_sec int,
  recording_url text,
  transcript text,
  summary text,
  body text,
  meta jsonb not null default '{}',
  primary key (id, occurred_at)
) partition by range (occurred_at);

alter sequence activities_id_seq owned by activities.id;

create index activities_lead_idx on activities (lead_id, occurred_at desc);
create index activities_company_idx on activities (company_id, occurred_at desc);
create index activities_actor_idx on activities (actor_id, occurred_at desc) where actor_id is not null;

-- Rows that fall outside every monthly partition land here rather than
-- failing the insert. Should stay empty; ensure_activity_partitions runs
-- ahead of time.
create table activities_default partition of activities default;
alter table activities_default enable row level security;

-- Creates last month's through N months ahead. Run monthly (pg_cron:
-- select cron.schedule('activity-partitions', '0 0 20 * *', 'select ensure_activity_partitions(3)')).
create or replace function ensure_activity_partitions(p_months_ahead int default 3)
returns void language plpgsql security definer set search_path = public as $$
declare
  i int;
  m date;
  t text;
begin
  for i in -1 .. p_months_ahead loop
    m := (date_trunc('month', now()) + make_interval(months => i))::date;
    t := 'activities_' || to_char(m, 'YYYY_MM');
    if to_regclass('public.' || t) is null then
      execute format(
        'create table public.%I partition of public.activities for values from (%L) to (%L)',
        t, m, (m + interval '1 month')::date);
      -- Partitions are tables in the public schema, so the API would serve
      -- them directly. RLS with no policy makes them unreadable that way;
      -- reads go through the parent, which has the real policies.
      execute format('alter table public.%I enable row level security', t);
    end if;
  end loop;
end $$;

select ensure_activity_partitions(3);

-- ---------------------------------------------------------------------
-- Tasks / follow-ups
-- ---------------------------------------------------------------------
create table tasks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies,
  lead_id uuid references leads on delete cascade,
  title text not null,
  kind text not null default 'call' check (kind in ('call', 'whatsapp', 'visit', 'test_drive', 'other')),
  due_at timestamptz not null default now(),
  status task_status not null default 'open',
  assignee_id uuid references profiles,
  ai_agent_id uuid references ai_agents,
  notes text,
  created_by uuid references profiles,
  created_via actor_type not null default 'human',
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index tasks_assignee_idx on tasks (assignee_id, due_at) where status = 'open';
create index tasks_lead_idx on tasks (lead_id);

-- ---------------------------------------------------------------------
-- Assignment: round-robin pools
-- ---------------------------------------------------------------------
create table assignment_pools (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies on delete cascade,
  pipeline_id uuid references pipelines on delete cascade,   -- null = any pipeline
  branch_id uuid references branches on delete cascade,      -- null = any branch
  name text not null,
  active boolean not null default true,
  unique (company_id, name)
);

create table pool_members (
  pool_id uuid not null references assignment_pools on delete cascade,
  profile_id uuid not null references profiles on delete cascade,
  active boolean not null default true,
  last_assigned_at timestamptz,
  primary key (pool_id, profile_id)
);

-- ---------------------------------------------------------------------
-- AI call / chat outcomes -> CRM updates
--
-- Rootle, Qcall, MCubes and the chatbot each send their own result codes.
-- Integrations translate those into the canonical codes below (provider =
-- null) or add provider-specific rows. Stages are named rather than
-- referenced so one rule works across every pipeline that has a stage of
-- that name; a pipeline without it keeps the lead where it is.
-- ---------------------------------------------------------------------
create table disposition_rules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies on delete cascade,   -- null = group default
  pipeline_id uuid references pipelines on delete cascade,  -- null = every pipeline
  provider ai_provider,                                      -- null = any provider
  code text not null check (code ~ '^[a-z0-9_]+$'),
  label text not null,
  target_stage_name text,
  reason_label text,
  set_temperature lead_temperature,
  followup_minutes int,
  counts_as_attempt boolean not null default false,
  handoff boolean not null default false,
  mark_dnd boolean not null default false,
  -- Nulls mean "any" here, so two group-wide rules for one code are a clash.
  unique nulls not distinct (company_id, pipeline_id, provider, code)
);

-- ---------------------------------------------------------------------
-- Automation rules ("when X happens, do Y") — the Salesforce-style piece
--
-- conditions: {"pipeline_kinds":[..], "source_codes":[..], "temperatures":[..],
--              "stage_names":[..], "model_ids":[..], "branch_ids":[..]}
--   (all optional; every listed key must match)
-- actions:    [{"type":"assign_pool","pool_id":".."},
--              {"type":"assign_ai_agent","ai_agent_id":".."},
--              {"type":"set_temperature","value":"hot"},
--              {"type":"create_task","title":"..","kind":"call","due_minutes":30},
--              {"type":"handoff","reason":".."},
--              {"type":"notify_owner","title":".."}]
-- ---------------------------------------------------------------------
create table automation_rules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies on delete cascade,
  name text not null,
  trigger text not null check (trigger in ('lead_created', 'stage_changed', 'handoff')),
  conditions jsonb not null default '{}',
  actions jsonb not null default '[]' check (jsonb_typeof(actions) = 'array'),
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create index automation_rules_idx on automation_rules (company_id, trigger, sort) where active;

-- ---------------------------------------------------------------------
-- Integrations and the intake queue
-- ---------------------------------------------------------------------
create table integrations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies on delete cascade,
  name text not null,
  provider ai_provider not null default 'other',
  purpose text not null check (purpose in ('intake', 'ai_outcome')),
  -- sha256 of the key, hex. The key itself is shown once, at creation.
  api_key_hash text not null unique,
  key_prefix text not null,
  default_source_id uuid references lead_sources on delete set null,
  default_pipeline_kind pipeline_kind,
  ai_agent_id uuid references ai_agents on delete set null,
  active boolean not null default true,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  unique (company_id, name)
);

-- Webhooks write here and return straight away; a worker turns rows into
-- leads. A burst from a lead-ad campaign queues instead of timing out.
create table intake_queue (
  id bigint generated always as identity primary key,
  integration_id uuid references integrations on delete set null,
  company_id uuid not null references companies,
  received_at timestamptz not null default now(),
  payload jsonb not null,
  status intake_status not null default 'pending',
  attempts int not null default 0,
  lead_id uuid references leads on delete set null,
  error text,
  processed_at timestamptz
);
create index intake_queue_pending_idx on intake_queue (id) where status = 'pending';
create index intake_queue_company_idx on intake_queue (company_id, received_at desc);

-- ---------------------------------------------------------------------
-- Notifications, login history
-- ---------------------------------------------------------------------
create table notifications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles on delete cascade,
  title text not null,
  body text,
  link text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_profile_idx on notifications (profile_id, created_at desc);

create table login_history (
  id bigint generated always as identity primary key,
  profile_id uuid not null references profiles on delete cascade,
  logged_in_at timestamptz not null default now(),
  ip text,
  user_agent text
);
create index login_history_profile_idx on login_history (profile_id, logged_in_at desc);

-- ---------------------------------------------------------------------
-- Daily rollups for dashboards
-- ---------------------------------------------------------------------
create table lead_daily_stats (
  day date not null,
  company_id uuid not null references companies on delete cascade,
  pipeline_id uuid not null references pipelines on delete cascade,
  source_id uuid not null,      -- zero uuid when the lead had no source
  created int not null default 0,
  created_by_ai int not null default 0,   -- leads that started with an AI handler
  duplicates int not null default 0,      -- repeat enquiries merged into an open lead
  handoffs int not null default 0,
  won int not null default 0,
  lost int not null default 0,
  junk int not null default 0,
  primary key (day, company_id, pipeline_id, source_id)
);
create index lead_daily_stats_company_idx on lead_daily_stats (company_id, day);

-- What AI calls and chats produced, per day and outcome code: the AI
-- control room reads this instead of counting crores of activity rows.
create table ai_outcome_daily (
  day date not null,
  company_id uuid not null references companies on delete cascade,
  outcome text not null,
  channel text not null,
  n int not null default 0,
  primary key (day, company_id, outcome, channel)
);

create or replace function ist_day(t timestamptz) returns date
language sql immutable as $$ select (t at time zone 'Asia/Kolkata')::date $$;

create or replace function bump_stat(
  p_day date, p_company uuid, p_pipeline uuid, p_source uuid, p_col text, p_n int default 1
) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_col not in ('created', 'created_by_ai', 'duplicates', 'handoffs', 'won', 'lost', 'junk') then
    raise exception 'unknown stat column %', p_col;
  end if;
  execute format(
    'insert into lead_daily_stats (day, company_id, pipeline_id, source_id, %1$I)
       values ($1, $2, $3, $4, $5)
     on conflict (day, company_id, pipeline_id, source_id)
       do update set %1$I = lead_daily_stats.%1$I + excluded.%1$I', p_col)
  using p_day, p_company, p_pipeline,
        coalesce(p_source, '00000000-0000-0000-0000-000000000000'::uuid), p_n;
end $$;

-- =====================================================================
-- Triggers
-- =====================================================================
create or replace function touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

create trigger customers_touch before update on customers
  for each row execute function touch_updated_at();

-- Keeps a lead internally consistent whoever writes it.
--
-- Not SECURITY DEFINER on purpose: current_user is then 'authenticated' for
-- an update sent straight from the browser, and the function owner for one
-- made inside move_lead_stage, assign_lead and the other logged functions.
-- That is how the trigger tells a direct edit from a sanctioned one.
create or replace function leads_before_write() returns trigger
language plpgsql set search_path = public as $$
declare
  v_stage stages%rowtype;
  v_pipeline_company uuid;
begin
  if tg_op = 'UPDATE' then
    if new.company_id <> old.company_id then
      raise exception 'A lead cannot move between companies';
    end if;
    -- Direct edits may change the details (interest, budget, remarks...).
    -- Stage, owner and who is handling it change only through the
    -- functions that log an activity for it, so the history is complete.
    if current_user = 'authenticated' and (
         new.lead_no, new.pipeline_id, new.stage_id, new.stage_reason_id, new.customer_id,
         new.handler, new.ai_agent_id, new.owner_id, new.needs_human, new.attempts,
         new.enquiry_count, new.created_by, new.created_via, new.created_at
       ) is distinct from (
         old.lead_no, old.pipeline_id, old.stage_id, old.stage_reason_id, old.customer_id,
         old.handler, old.ai_agent_id, old.owner_id, old.needs_human, old.attempts,
         old.enquiry_count, old.created_by, old.created_via, old.created_at
       ) then
      raise exception 'Stage, owner and handler change through their own actions, not a direct edit'
        using errcode = '42501';
    end if;
    new.updated_at := now();
  end if;

  if tg_op = 'INSERT' or new.stage_id is distinct from old.stage_id
     or new.pipeline_id is distinct from old.pipeline_id then
    select * into v_stage from stages where id = new.stage_id;
    if v_stage.pipeline_id is distinct from new.pipeline_id then
      raise exception 'Stage does not belong to the lead''s pipeline';
    end if;
    select company_id into v_pipeline_company from pipelines where id = new.pipeline_id;
    if v_pipeline_company <> new.company_id then
      raise exception 'Pipeline belongs to a different company';
    end if;
    new.stage_category := v_stage.category;
    if tg_op = 'UPDATE' then
      new.stage_changed_at := now();
      if new.stage_reason_id is not distinct from old.stage_reason_id then
        new.stage_reason_id := null;   -- an old stage's reason doesn't carry over
      end if;
    end if;
    if v_stage.category = 'open' then
      new.closed_at := null;
    else
      new.closed_at := coalesce(new.closed_at, now());
      new.needs_human := false;
      new.next_followup_at := null;
    end if;
  end if;

  if new.stage_reason_id is not null and not exists (
    select 1 from stage_reasons where id = new.stage_reason_id and stage_id = new.stage_id
  ) then
    raise exception 'Reason does not belong to the stage';
  end if;

  if new.branch_id is not null and not exists (
    select 1 from branches where id = new.branch_id and company_id = new.company_id
  ) then
    raise exception 'Branch belongs to a different company';
  end if;

  return new;
end $$;

create trigger leads_before_write before insert or update on leads
  for each row execute function leads_before_write();

create or replace function leads_after_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_day date := ist_day(now());
begin
  if tg_op = 'INSERT' then
    perform bump_stat(ist_day(new.created_at), new.company_id, new.pipeline_id, new.source_id, 'created');
    if new.handler <> 'human' then
      perform bump_stat(ist_day(new.created_at), new.company_id, new.pipeline_id, new.source_id, 'created_by_ai');
    end if;
    insert into customer_companies (customer_id, company_id)
      values (new.customer_id, new.company_id) on conflict do nothing;
    return null;
  end if;

  if old.stage_category = 'open' and new.stage_category <> 'open' then
    perform bump_stat(v_day, new.company_id, new.pipeline_id, new.source_id, new.stage_category::text);
  elsif old.stage_category <> 'open' and new.stage_category <> old.stage_category then
    -- Corrected from one closed state to another, or reopened: move the count.
    perform bump_stat(v_day, new.company_id, new.pipeline_id, new.source_id, old.stage_category::text, -1);
    if new.stage_category <> 'open' then
      perform bump_stat(v_day, new.company_id, new.pipeline_id, new.source_id, new.stage_category::text);
    end if;
  end if;

  if new.needs_human and not old.needs_human then
    perform bump_stat(v_day, new.company_id, new.pipeline_id, new.source_id, 'handoffs');
  end if;
  return null;
end $$;

create trigger leads_after_write after insert or update on leads
  for each row execute function leads_after_write();

-- =====================================================================
-- Business functions
-- =====================================================================

create or replace function next_lead_no(p_company uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_period text := to_char(now() at time zone 'Asia/Kolkata', 'YYMM');
  v_seq int;
  v_code text;
begin
  insert into lead_counters (company_id, period, last_seq) values (p_company, v_period, 1)
  on conflict (company_id, period) do update set last_seq = lead_counters.last_seq + 1
  returning last_seq into v_seq;
  select code into v_code from companies where id = p_company;
  return v_code || '-' || v_period || '-' || lpad(v_seq::text, 6, '0');
end $$;

-- Next person from a round-robin pool. SKIP LOCKED so two leads assigned at
-- the same moment go to two different people instead of queueing.
create or replace function pick_pool_member(p_pool uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_profile uuid;
begin
  select m.profile_id into v_profile
  from pool_members m
  join profiles p on p.id = m.profile_id and p.active
  where m.pool_id = p_pool and m.active
  order by m.last_assigned_at nulls first
  limit 1
  for update of m skip locked;

  if v_profile is not null then
    update pool_members set last_assigned_at = now()
    where pool_id = p_pool and profile_id = v_profile;
  end if;
  return v_profile;
end $$;

-- The most specific active pool for a lead: pipeline + branch, then
-- pipeline, then branch, then the company-wide pool.
create or replace function pool_for_lead(p_lead leads) returns uuid
language sql stable security definer set search_path = public as $$
  select id from assignment_pools
  where company_id = p_lead.company_id and active
    and (pipeline_id is null or pipeline_id = p_lead.pipeline_id)
    and (branch_id is null or branch_id = p_lead.branch_id)
  order by (pipeline_id is not null) desc, (branch_id is not null) desc, name
  limit 1
$$;

create or replace function notify(p_profile uuid, p_title text, p_body text, p_link text)
returns void language sql security definer set search_path = public as $$
  insert into notifications (profile_id, title, body, link)
  select p_profile, p_title, p_body, p_link where p_profile is not null
$$;

-- Puts a lead in front of a person. Used when the AI reaches something it
-- shouldn't handle alone (test drive, a hot buyer, a complaint) and by rules.
create or replace function handoff_lead(
  p_lead uuid, p_reason text, p_actor actor_type default 'system', p_depth int default 0
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  l leads%rowtype;
  v_owner uuid;
begin
  select * into l from leads where id = p_lead for update;
  if not found then raise exception 'Lead not found'; end if;
  if l.stage_category <> 'open' then return l.owner_id; end if;

  v_owner := l.owner_id;
  if v_owner is null then
    v_owner := pick_pool_member(pool_for_lead(l));
  end if;

  update leads set
    needs_human = true,
    handler = 'human',
    handoff_reason = p_reason,
    handoff_at = now(),
    owner_id = v_owner,
    next_followup_at = now()
  where id = p_lead;

  insert into activities (lead_id, customer_id, company_id, kind, actor_type, ai_agent_id, body, meta)
  values (p_lead, l.customer_id, l.company_id, 'handoff', p_actor, l.ai_agent_id, p_reason,
          jsonb_build_object('owner_id', v_owner));

  if v_owner is not null then
    insert into tasks (company_id, lead_id, title, kind, due_at, assignee_id, created_via)
    values (l.company_id, p_lead, 'Handoff: ' || coalesce(p_reason, 'needs a person'), 'call', now(), v_owner, p_actor);
    perform notify(v_owner, 'Lead ' || l.lead_no || ' handed to you', p_reason, '/crm/leads/' || p_lead);
  end if;

  perform run_automation(p_lead, 'handoff', p_depth + 1);
  return v_owner;
end $$;

-- Evaluates the company's automation rules for one event.
create or replace function run_automation(p_lead uuid, p_trigger text, p_depth int default 0)
returns int language plpgsql security definer set search_path = public as $$
declare
  l leads%rowtype;
  r automation_rules%rowtype;
  a jsonb;
  c jsonb;
  v_kind text;
  v_source text;
  v_stage text;
  v_owner uuid;
  v_fired int := 0;
begin
  -- Rules can trigger rules (a handoff action fires the handoff trigger).
  -- Two levels is enough for any sensible setup and stops a loop.
  if p_depth > 2 then return 0; end if;

  select * into l from leads where id = p_lead;
  if not found then return 0; end if;
  select kind::text into v_kind from pipelines where id = l.pipeline_id;
  select code into v_source from lead_sources where id = l.source_id;
  select name into v_stage from stages where id = l.stage_id;

  for r in
    select * from automation_rules
    where company_id = l.company_id and trigger = p_trigger and active
    order by sort, created_at
  loop
    c := r.conditions;
    continue when c ? 'pipeline_kinds' and not (c->'pipeline_kinds') ? v_kind;
    continue when c ? 'source_codes' and not (c->'source_codes') ? coalesce(v_source, '');
    continue when c ? 'temperatures' and not (c->'temperatures') ? coalesce(l.temperature::text, '');
    continue when c ? 'stage_names' and not (c->'stage_names') ? coalesce(v_stage, '');
    continue when c ? 'model_ids' and not (c->'model_ids') ? coalesce(l.interest_model_id::text, '');
    continue when c ? 'branch_ids' and not (c->'branch_ids') ? coalesce(l.branch_id::text, '');

    v_fired := v_fired + 1;
    for a in select * from jsonb_array_elements(r.actions) loop
      case a->>'type'
        when 'assign_pool' then
          v_owner := pick_pool_member((a->>'pool_id')::uuid);
          if v_owner is not null then
            update leads set owner_id = v_owner where id = p_lead;
            insert into activities (lead_id, customer_id, company_id, kind, actor_type, body, meta)
            values (p_lead, l.customer_id, l.company_id, 'assignment', 'automation',
                    'Assigned by rule "' || r.name || '"', jsonb_build_object('owner_id', v_owner, 'rule_id', r.id));
            perform notify(v_owner, 'New lead ' || l.lead_no, r.name, '/crm/leads/' || p_lead);
          end if;
        when 'assign_ai_agent' then
          update leads set
            ai_agent_id = (a->>'ai_agent_id')::uuid,
            handler = (select kind from ai_agents where id = (a->>'ai_agent_id')::uuid),
            needs_human = false,
            next_followup_at = coalesce(next_followup_at, now())
          where id = p_lead and stage_category = 'open';
        when 'set_temperature' then
          update leads set temperature = (a->>'value')::lead_temperature where id = p_lead;
        when 'create_task' then
          select owner_id into v_owner from leads where id = p_lead;
          insert into tasks (company_id, lead_id, title, kind, due_at, assignee_id, created_via)
          values (l.company_id, p_lead, coalesce(a->>'title', 'Follow up'),
                  coalesce(a->>'kind', 'call'),
                  now() + make_interval(mins => coalesce((a->>'due_minutes')::int, 0)),
                  v_owner, 'automation');
        when 'handoff' then
          perform handoff_lead(p_lead, coalesce(a->>'reason', r.name), 'automation', p_depth);
        when 'notify_owner' then
          select owner_id into v_owner from leads where id = p_lead;
          perform notify(v_owner, coalesce(a->>'title', r.name), l.lead_no, '/crm/leads/' || p_lead);
        else
          raise warning 'automation rule %: unknown action %', r.id, a->>'type';
      end case;
    end loop;
  end loop;
  return v_fired;
end $$;

-- ---------------------------------------------------------------------
-- create_or_merge_lead — the one way a lead comes into existence.
--
-- Used by manual entry, Excel import and every intake webhook, so the
-- duplicate check, numbering, AI-first routing and rules are the same
-- however the lead arrived. Payload keys (all optional except phone and a
-- way to find the company and pipeline):
--   company_id | company_code, pipeline_id | pipeline_kind,
--   phone, name, email, city, alt_phone,
--   source_id | source_code, campaign, form_name, external_ref,
--   branch_id | branch_name, model_id | model_name, variant, budget,
--   exchange_required, finance_required, insurance_required,
--   test_drive_requested, purchase_timeline, temperature, remarks,
--   registration_no, vehicle_make, vehicle_model,
--   owner_id (manual entry: take it yourself), custom (object),
--   created_via (service callers only)
-- Returns {lead_id, lead_no, duplicate}.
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
-- apply_call_outcome — what an AI call or chat produced.
--
-- Called by the AI-outcome webhook (service role). Logs the call, then
-- applies the matching disposition rule: stage, reason, temperature,
-- follow-up, attempt count, and a handoff when a person is needed.
-- p: {code, channel ('call'|'whatsapp'|'sms'), direction, duration_sec,
--     recording_url, transcript, summary, callback_at,
--     extracted: {model_name, budget, test_drive_requested, exchange_required,
--                 finance_required, purchase_timeline, temperature}}
-- ---------------------------------------------------------------------
create or replace function apply_call_outcome(
  p_lead uuid, p_provider ai_provider, p_ai_agent uuid, p jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  l leads%rowtype;
  pl pipelines%rowtype;
  r disposition_rules%rowtype;
  v_code text := lower(coalesce(p->>'code', ''));
  v_kind actor_type;
  v_channel activity_kind := coalesce(nullif(p->>'channel', ''), 'call')::activity_kind;
  v_stage stages%rowtype;
  v_reason uuid;
  v_attempts int;
  v_followup timestamptz;
  v_exhausted boolean := false;
  v_handoff boolean := false;
  x jsonb := coalesce(p->'extracted', '{}');
  v_model uuid;
  v_settings ai_settings%rowtype;
  v_confirm text;
begin
  select * into l from leads where id = p_lead for update;
  if not found then raise exception 'Lead not found'; end if;
  select * into pl from pipelines where id = l.pipeline_id;
  select kind into v_kind from ai_agents where id = p_ai_agent;
  v_kind := coalesce(v_kind, case when v_channel = 'call' then 'ai_caller' else 'ai_chatbot' end::actor_type);

  insert into activities (lead_id, customer_id, company_id, kind, direction, actor_type, ai_agent_id,
                          provider, outcome, duration_sec, recording_url, transcript, summary, meta)
  values (l.id, l.customer_id, l.company_id, v_channel, coalesce(p->>'direction', 'outbound'),
          v_kind, p_ai_agent, p_provider, v_code, nullif(p->>'duration_sec', '')::int,
          p->>'recording_url', p->>'transcript', p->>'summary', coalesce(x, '{}'));

  insert into ai_outcome_daily (day, company_id, outcome, channel, n)
  values (ist_day(now()), l.company_id, coalesce(nullif(v_code, ''), 'unknown'), v_channel::text, 1)
  on conflict (day, company_id, outcome, channel) do update set n = ai_outcome_daily.n + 1;

  -- Closed leads still get the call logged, but nothing moves.
  if l.stage_category <> 'open' then
    return jsonb_build_object('applied', false, 'reason', 'lead is closed');
  end if;

  -- Most specific rule wins: pipeline+provider, pipeline, company+provider,
  -- company, group default.
  select * into r from disposition_rules d
  where d.code = v_code
    and (d.company_id is null or d.company_id = l.company_id)
    and (d.pipeline_id is null or d.pipeline_id = l.pipeline_id)
    and (d.provider is null or d.provider = p_provider)
  order by (d.pipeline_id is not null) desc, (d.company_id is not null) desc, (d.provider is not null) desc
  limit 1;

  v_attempts := case when found and r.counts_as_attempt then l.attempts + 1 else 0 end;

  if r.id is not null and r.target_stage_name is not null then
    select * into v_stage from stages
    where pipeline_id = l.pipeline_id and lower(name) = lower(r.target_stage_name);
  end if;

  if v_attempts >= pl.max_attempts then
    v_exhausted := true;
    select * into v_stage from stages
    where pipeline_id = l.pipeline_id and lower(name) = lower(pl.exhausted_stage_name);
    select id into v_reason from stage_reasons
    where stage_id = v_stage.id and lower(label) = lower(pl.exhausted_reason_label);
  elsif r.reason_label is not null then
    select id into v_reason from stage_reasons
    where stage_id = coalesce(v_stage.id, l.stage_id) and lower(label) = lower(r.reason_label);
  end if;

  -- Autonomy: may the AI close this lead on its own? If the company says
  -- no, the lead stays where it is and goes to a person to confirm. Running
  -- out of attempts is the retry policy, not the AI's judgement, so it
  -- always applies.
  if not v_exhausted and v_stage.id is not null and v_stage.category in ('lost', 'junk') then
    select * into v_settings from ai_settings where company_id = l.company_id;
    if (v_stage.category = 'junk' and not coalesce(v_settings.ai_may_close_junk, true))
       or (v_stage.category = 'lost' and not coalesce(v_settings.ai_may_close_lost, false)) then
      v_confirm := 'AI suggests closing as ' || v_stage.name || ': ' || coalesce(r.label, v_code) || '. Please confirm.';
      v_stage := null;
      v_reason := null;
    end if;
  end if;

  v_followup := coalesce(
    nullif(p->>'callback_at', '')::timestamptz,
    case when r.followup_minutes is not null then now() + make_interval(mins => r.followup_minutes) end,
    case when r.counts_as_attempt then now() + make_interval(mins => pl.retry_minutes) end,
    l.next_followup_at);

  if x ? 'model_name' then
    select id into v_model from vehicle_models
    where lower(model) = lower(x->>'model_name') and (company_id = l.company_id or company_id is null)
    order by company_id nulls last limit 1;
  end if;

  update leads set
    stage_id = coalesce(v_stage.id, stage_id),
    stage_reason_id = coalesce(v_reason, case when v_stage.id is not null then null else stage_reason_id end),
    temperature = coalesce(nullif(x->>'temperature', '')::lead_temperature, r.set_temperature, temperature),
    attempts = v_attempts,
    next_followup_at = v_followup,
    last_activity_at = now(),
    first_response_at = coalesce(first_response_at, now()),
    interest_model_id = coalesce(v_model, interest_model_id),
    budget = coalesce(nullif(x->>'budget', '')::numeric, budget),
    test_drive_requested = coalesce((x->>'test_drive_requested')::boolean, test_drive_requested),
    exchange_required = coalesce((x->>'exchange_required')::boolean, exchange_required),
    finance_required = coalesce((x->>'finance_required')::boolean, finance_required),
    purchase_timeline = coalesce(nullif(x->>'purchase_timeline', ''), purchase_timeline),
    ai_summary = coalesce(nullif(p->>'summary', ''), ai_summary)
  where id = l.id;

  if r.mark_dnd then
    update customers set dnd = true where id = l.customer_id;
  end if;

  select * into l from leads where id = p_lead;
  if l.stage_category = 'open' and not l.needs_human then
    if v_confirm is not null then
      v_handoff := true;
      perform handoff_lead(l.id, v_confirm, v_kind);
    elsif r.handoff then
      v_handoff := true;
      perform handoff_lead(l.id, coalesce(r.label, 'AI requested a person'), v_kind);
    elsif v_stage.id is not null and v_stage.is_handoff then
      v_handoff := true;
      perform handoff_lead(l.id, v_stage.name || ' booked by AI', v_kind);
    end if;
  end if;

  if v_stage.id is not null then
    perform run_automation(l.id, 'stage_changed');
  end if;

  return jsonb_build_object(
    'applied', r.id is not null or v_exhausted,
    'rule', r.code,
    'stage', (select s.name from stages s join leads x on x.stage_id = s.id where x.id = l.id),
    'handoff', v_handoff,
    'exhausted', v_exhausted);
end $$;

-- ---------------------------------------------------------------------
-- Human actions on a lead
-- ---------------------------------------------------------------------
create or replace function assert_can_see_lead(p_lead uuid) returns leads
language plpgsql stable security definer set search_path = public as $$
declare l leads%rowtype;
begin
  select * into l from leads where id = p_lead;
  if not found or not can_see_lead(l.company_id, l.branch_id, l.owner_id) then
    raise exception 'Lead not found' using errcode = '42501';
  end if;
  return l;
end $$;

create or replace function move_lead_stage(
  p_lead uuid, p_stage uuid, p_reason uuid default null, p_note text default null
) returns void language plpgsql security definer set search_path = public as $$
declare
  l leads%rowtype := assert_can_see_lead(p_lead);
  v_from text;
  v_to text;
begin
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

-- A person logs a call / note / visit and sets when to follow up.
create or replace function log_lead_activity(
  p_lead uuid, p_kind activity_kind, p_outcome text default null, p_body text default null,
  p_next_followup timestamptz default null, p_temperature lead_temperature default null
) returns void language plpgsql security definer set search_path = public as $$
declare l leads%rowtype := assert_can_see_lead(p_lead);
begin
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

create or replace function take_over_lead(p_lead uuid) returns void
language plpgsql security definer set search_path = public as $$
declare l leads%rowtype := assert_can_see_lead(p_lead);
begin
  update leads set owner_id = auth.uid(), handler = 'human', needs_human = false
  where id = p_lead;
  insert into activities (lead_id, customer_id, company_id, kind, actor_type, actor_id, body)
  values (p_lead, l.customer_id, l.company_id, 'assignment', 'human', auth.uid(), 'Taken over');
end $$;

-- Back to the AI for nurturing (e.g. "call me in three months").
create or replace function release_lead_to_ai(p_lead uuid, p_followup timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  l leads%rowtype := assert_can_see_lead(p_lead);
  v_ai uuid;
  v_kind actor_type;
begin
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

-- Reassign (managers / team leads; the trigger stops "own" scope).
create or replace function assign_lead(p_lead uuid, p_owner uuid) returns void
language plpgsql security definer set search_path = public as $$
declare l leads%rowtype := assert_can_see_lead(p_lead);
begin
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
-- Intake worker: turns queued webhook payloads into leads.
-- ---------------------------------------------------------------------
create or replace function process_intake_batch(p_limit int default 200) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  q intake_queue%rowtype;
  i integrations%rowtype;
  v_payload jsonb;
  v_res jsonb;
  v_done int := 0;
  v_dup int := 0;
  v_failed int := 0;
begin
  for q in
    select * from intake_queue where status = 'pending'
    order by id limit p_limit for update skip locked
  loop
    begin
      select * into i from integrations where id = q.integration_id;
      v_payload := jsonb_build_object('company_id', q.company_id, 'created_via', 'integration')
        || case when i.default_source_id is not null then jsonb_build_object('source_id', i.default_source_id) else '{}' end
        || case when i.default_pipeline_kind is not null then jsonb_build_object('pipeline_kind', i.default_pipeline_kind) else '{}' end
        || (q.payload - 'company_id' - 'company_code' - 'created_via');
      v_res := create_or_merge_lead(v_payload);
      update intake_queue set
        status = case when (v_res->>'duplicate')::boolean then 'duplicate' else 'done' end::intake_status,
        lead_id = (v_res->>'lead_id')::uuid, processed_at = now(), attempts = attempts + 1, error = null
      where id = q.id;
      if (v_res->>'duplicate')::boolean then v_dup := v_dup + 1; else v_done := v_done + 1; end if;
    exception when others then
      update intake_queue set status = 'failed', error = sqlerrm, attempts = attempts + 1, processed_at = now()
      where id = q.id;
      v_failed := v_failed + 1;
    end;
  end loop;
  return jsonb_build_object('created', v_done, 'duplicates', v_dup, 'failed', v_failed);
end $$;

-- Recomputes the dashboard rollups from the leads themselves. The triggers
-- keep them current day to day; this is for after a bulk load or a data
-- correction that went around them. created_by_ai is approximated as "has
-- an AI agent", and handoffs count each lead's latest handoff only.
create or replace function rebuild_lead_daily_stats(p_company uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from lead_daily_stats where p_company is null or company_id = p_company;

  insert into lead_daily_stats (day, company_id, pipeline_id, source_id,
                                created, created_by_ai, duplicates, handoffs, won, lost, junk)
  select day, company_id, pipeline_id, source_id,
         sum(created), sum(created_by_ai), sum(duplicates), sum(handoffs), sum(won), sum(lost), sum(junk)
  from (
    select ist_day(created_at) as day, company_id, pipeline_id,
           coalesce(source_id, '00000000-0000-0000-0000-000000000000') source_id,
           1 created, (ai_agent_id is not null)::int created_by_ai, 0 duplicates, 0 handoffs, 0 won, 0 lost, 0 junk
    from leads where p_company is null or company_id = p_company
    union all
    select ist_day(closed_at), company_id, pipeline_id,
           coalesce(source_id, '00000000-0000-0000-0000-000000000000'),
           0, 0, 0, 0,
           (stage_category = 'won')::int, (stage_category = 'lost')::int, (stage_category = 'junk')::int
    from leads where closed_at is not null and (p_company is null or company_id = p_company)
    union all
    select ist_day(handoff_at), company_id, pipeline_id,
           coalesce(source_id, '00000000-0000-0000-0000-000000000000'),
           0, 0, 0, 1, 0, 0, 0
    from leads where handoff_at is not null and (p_company is null or company_id = p_company)
    union all
    select ist_day(a.occurred_at), l.company_id, l.pipeline_id,
           coalesce(l.source_id, '00000000-0000-0000-0000-000000000000'),
           0, 0, 1, 0, 0, 0, 0
    from activities a join leads l on l.id = a.lead_id
    where a.kind = 'enquiry' and a.body = 'Repeat enquiry'
      and (p_company is null or l.company_id = p_company)
  ) x
  group by day, company_id, pipeline_id, source_id;
end $$;

-- An AI agent's work queue: open leads it is handling whose follow-up is
-- due. The dialer pulls this, calls, and posts each outcome back.
create or replace function ai_due_leads(p_company uuid, p_ai_agent uuid default null, p_limit int default 100)
returns table (lead_id uuid, lead_no text, company_id uuid, ai_agent_id uuid, phone text, full_name text,
               kind pipeline_kind, pipeline text, stage text, attempts int, model text, ai_summary text)
language sql stable security definer set search_path = public as $$
  select l.id, l.lead_no, l.company_id, l.ai_agent_id, c.phone, c.full_name, pl.kind, pl.name, s.name,
         l.attempts, m.model, l.ai_summary
  from leads l
  join customers c on c.id = l.customer_id and not c.dnd
  join pipelines pl on pl.id = l.pipeline_id
  join stages s on s.id = l.stage_id
  left join vehicle_models m on m.id = l.interest_model_id
  where l.company_id = p_company
    and (p_ai_agent is null or l.ai_agent_id = p_ai_agent)
    and l.stage_category = 'open' and l.handler <> 'human' and not l.needs_human
    and l.next_followup_at <= now()
  order by l.next_followup_at
  limit least(p_limit, 1000)
$$;

-- Excel / CSV import: one round trip per chunk instead of one per row.
-- Each row goes through create_or_merge_lead, so duplicates merge and
-- routing is the same as any other lead. A bad row is reported, not fatal.
create or replace function import_leads(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  i int := 0;
  v_res jsonb;
  v_created int := 0;
  v_dup int := 0;
  v_errors jsonb := '[]';
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then
    raise exception 'Send between 1 and 2000 rows per call';
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    begin
      v_res := create_or_merge_lead(r);
      if (v_res->>'duplicate')::boolean then v_dup := v_dup + 1; else v_created := v_created + 1; end if;
    exception when others then
      v_errors := v_errors || jsonb_build_object('row', coalesce((r->>'_row')::int, i), 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('created', v_created, 'duplicates', v_dup, 'errors', v_errors);
end $$;

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table companies enable row level security;
alter table branches enable row level security;
alter table profiles enable row level security;
alter table lead_sources enable row level security;
alter table ai_agents enable row level security;
alter table pipelines enable row level security;
alter table stages enable row level security;
alter table stage_reasons enable row level security;
alter table vehicle_models enable row level security;
alter table customers enable row level security;
alter table customer_companies enable row level security;
alter table vehicles enable row level security;
alter table lead_counters enable row level security;
alter table leads enable row level security;
alter table activities enable row level security;
alter table tasks enable row level security;
alter table assignment_pools enable row level security;
alter table pool_members enable row level security;
alter table disposition_rules enable row level security;
alter table automation_rules enable row level security;
alter table integrations enable row level security;
alter table intake_queue enable row level security;
alter table notifications enable row level security;
alter table login_history enable row level security;
alter table lead_daily_stats enable row level security;

-- Reference data every signed-in person may read.
create policy companies_read on companies for select to authenticated using (true);
create policy branches_read on branches for select to authenticated using (true);
create policy branches_admin on branches for all to authenticated
  using (can_admin_company(company_id)) with check (can_admin_company(company_id));

-- Profiles: yourself, your company's people, everyone for the group admin.
-- Writes go through server actions with the service key (creating staff
-- needs the auth admin API anyway), so there is no write policy: nobody can
-- promote themselves from the browser.
create policy profiles_read on profiles for select to authenticated using (
  id = (select auth.uid()) or (select is_group_admin()) or company_id = (select my_company()));

-- Company configuration: members read, admins write.
create policy lead_sources_read on lead_sources for select to authenticated
  using ((select is_group_admin()) or company_id = (select my_company()));
create policy lead_sources_admin on lead_sources for all to authenticated
  using (can_admin_company(company_id)) with check (can_admin_company(company_id));

create policy ai_agents_read on ai_agents for select to authenticated
  using (company_id is null or (select is_group_admin()) or company_id = (select my_company()));
create policy ai_agents_admin on ai_agents for all to authenticated
  using (case when company_id is null then (select is_group_admin()) else can_admin_company(company_id) end)
  with check (case when company_id is null then (select is_group_admin()) else can_admin_company(company_id) end);

create policy pipelines_read on pipelines for select to authenticated
  using ((select is_group_admin()) or company_id = (select my_company()));
create policy pipelines_admin on pipelines for all to authenticated
  using (can_admin_company(company_id)) with check (can_admin_company(company_id));

create policy stages_read on stages for select to authenticated using (
  exists (select 1 from pipelines p where p.id = pipeline_id));
create policy stages_admin on stages for all to authenticated
  using (exists (select 1 from pipelines p where p.id = pipeline_id and can_admin_company(p.company_id)))
  with check (exists (select 1 from pipelines p where p.id = pipeline_id and can_admin_company(p.company_id)));

create policy stage_reasons_read on stage_reasons for select to authenticated using (
  exists (select 1 from stages s where s.id = stage_id));
create policy stage_reasons_admin on stage_reasons for all to authenticated
  using (exists (select 1 from stages s join pipelines p on p.id = s.pipeline_id
                 where s.id = stage_id and can_admin_company(p.company_id)))
  with check (exists (select 1 from stages s join pipelines p on p.id = s.pipeline_id
                      where s.id = stage_id and can_admin_company(p.company_id)));

create policy vehicle_models_read on vehicle_models for select to authenticated
  using (company_id is null or (select is_group_admin()) or company_id = (select my_company()));
create policy vehicle_models_admin on vehicle_models for all to authenticated
  using (case when company_id is null then (select is_group_admin()) else can_admin_company(company_id) end)
  with check (case when company_id is null then (select is_group_admin()) else can_admin_company(company_id) end);

-- Customers: visible once your company has dealt with them. Created only
-- through create_or_merge_lead (so the phone is always normalised); people
-- may correct the details of a customer they can see.
create policy customers_read on customers for select to authenticated using (
  (select is_group_admin()) or exists (
    select 1 from customer_companies cc
    where cc.customer_id = customers.id and cc.company_id = (select my_company())));
create policy customers_update on customers for update to authenticated
  using ((select is_group_admin()) or exists (
    select 1 from customer_companies cc
    where cc.customer_id = customers.id and cc.company_id = (select my_company())))
  with check (true);

create policy customer_companies_read on customer_companies for select to authenticated
  using ((select is_group_admin()) or company_id = (select my_company()));

create policy vehicles_read on vehicles for select to authenticated using (
  (select is_group_admin()) or exists (
    select 1 from customer_companies cc
    where cc.customer_id = vehicles.customer_id and cc.company_id = (select my_company())));
create policy vehicles_write on vehicles for update to authenticated
  using ((select is_group_admin()) or exists (
    select 1 from customer_companies cc
    where cc.customer_id = vehicles.customer_id and cc.company_id = (select my_company())))
  with check (true);

-- Leads. Inserts only through create_or_merge_lead; updates of the plain
-- fields (interest, budget, remarks...) directly, under the same visibility.
create policy leads_read on leads for select to authenticated
  using (can_see_lead(company_id, branch_id, owner_id));
create policy leads_update on leads for update to authenticated
  using (can_see_lead(company_id, branch_id, owner_id))
  with check (can_see_lead(company_id, branch_id, owner_id));
create policy leads_delete on leads for delete to authenticated
  using (can_admin_company(company_id));

create policy activities_read on activities for select to authenticated using (
  case when lead_id is not null
    then exists (select 1 from leads l where l.id = activities.lead_id)
    else (select is_group_admin()) or company_id = (select my_company()) end);

create policy tasks_read on tasks for select to authenticated using (
  assignee_id = (select auth.uid())
  or (lead_id is not null and exists (select 1 from leads l where l.id = tasks.lead_id))
  or (lead_id is null and can_admin_company(company_id)));
create policy tasks_insert on tasks for insert to authenticated with check (
  created_via = 'human' and created_by = (select auth.uid())
  and ((select is_group_admin()) or company_id = (select my_company()))
  and (lead_id is null or exists (select 1 from leads l where l.id = tasks.lead_id)));
create policy tasks_update on tasks for update to authenticated
  using (assignee_id = (select auth.uid())
         or (lead_id is not null and exists (select 1 from leads l where l.id = tasks.lead_id)))
  with check ((select is_group_admin()) or company_id = (select my_company()));

create policy pools_read on assignment_pools for select to authenticated
  using ((select is_group_admin()) or company_id = (select my_company()));
create policy pools_admin on assignment_pools for all to authenticated
  using (can_admin_company(company_id)) with check (can_admin_company(company_id));

create policy pool_members_read on pool_members for select to authenticated using (
  exists (select 1 from assignment_pools p where p.id = pool_id));
create policy pool_members_admin on pool_members for all to authenticated
  using (exists (select 1 from assignment_pools p where p.id = pool_id and can_admin_company(p.company_id)))
  with check (exists (select 1 from assignment_pools p where p.id = pool_id and can_admin_company(p.company_id)));

create policy disposition_rules_read on disposition_rules for select to authenticated
  using (company_id is null or (select is_group_admin()) or company_id = (select my_company()));
create policy disposition_rules_admin on disposition_rules for all to authenticated
  using (case when company_id is null then (select is_group_admin()) else can_admin_company(company_id) end)
  with check (case when company_id is null then (select is_group_admin()) else can_admin_company(company_id) end);

create policy automation_rules_read on automation_rules for select to authenticated
  using ((select is_group_admin()) or company_id = (select my_company()));
create policy automation_rules_admin on automation_rules for all to authenticated
  using (can_admin_company(company_id)) with check (can_admin_company(company_id));

-- Integrations: admins only. Keys are created by a server action (it hashes
-- them), so admins may read and toggle but not insert from the browser.
create policy integrations_read on integrations for select to authenticated
  using (can_admin_company(company_id));
create policy integrations_update on integrations for update to authenticated
  using (can_admin_company(company_id)) with check (can_admin_company(company_id));

create policy intake_queue_read on intake_queue for select to authenticated
  using (can_admin_company(company_id));

create policy notifications_own on notifications for select to authenticated
  using (profile_id = (select auth.uid()));
create policy notifications_mark_read on notifications for update to authenticated
  using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));

create policy login_history_read on login_history for select to authenticated
  using (profile_id = (select auth.uid()) or exists (
    select 1 from profiles p where p.id = login_history.profile_id and can_admin_company(p.company_id))
    or (select is_group_admin()));
create policy login_history_insert on login_history for insert to authenticated
  with check (profile_id = (select auth.uid()));

-- Dashboard rollups: company-wide numbers, for people with company scope.
create policy lead_daily_stats_read on lead_daily_stats for select to authenticated using (
  (select is_group_admin())
  or (company_id = (select my_company()) and (select lead_scope()) in ('company', 'branch', 'team')));

alter table ai_outcome_daily enable row level security;
create policy ai_outcome_daily_read on ai_outcome_daily for select to authenticated using (
  (select is_group_admin())
  or (company_id = (select my_company()) and (select lead_scope()) in ('company', 'branch', 'team')));

-- =====================================================================
-- Function privileges
--
-- Supabase grants EXECUTE to everyone by default. The functions below act
-- for integrations and AI agents, or are internals; the browser must not be
-- able to call them.
-- =====================================================================
revoke execute on function apply_call_outcome(uuid, ai_provider, uuid, jsonb) from public, anon, authenticated;
revoke execute on function handoff_lead(uuid, text, actor_type, int) from public, anon, authenticated;
revoke execute on function run_automation(uuid, text, int) from public, anon, authenticated;
revoke execute on function process_intake_batch(int) from public, anon, authenticated;
revoke execute on function ai_due_leads(uuid, uuid, int) from public, anon, authenticated;
revoke execute on function import_leads(jsonb) from public, anon;
revoke execute on function rebuild_lead_daily_stats(uuid) from public, anon, authenticated;
revoke execute on function bump_stat(date, uuid, uuid, uuid, text, int) from public, anon, authenticated;
revoke execute on function pick_pool_member(uuid) from public, anon, authenticated;
revoke execute on function next_lead_no(uuid) from public, anon, authenticated;
revoke execute on function notify(uuid, text, text, text) from public, anon, authenticated;
revoke execute on function ensure_activity_partitions(int) from public, anon, authenticated;
revoke execute on function create_or_merge_lead(jsonb) from public, anon;

grant execute on function apply_call_outcome(uuid, ai_provider, uuid, jsonb) to service_role;
grant execute on function handoff_lead(uuid, text, actor_type, int) to service_role;
grant execute on function process_intake_batch(int) to service_role;
grant execute on function ai_due_leads(uuid, uuid, int) to service_role;
grant execute on function import_leads(jsonb) to authenticated, service_role;
grant execute on function rebuild_lead_daily_stats(uuid) to service_role;
grant execute on function ensure_activity_partitions(int) to service_role;
grant execute on function create_or_merge_lead(jsonb) to authenticated, service_role;

-- Human lead actions: signed-in staff only, and each checks visibility.
revoke execute on function move_lead_stage(uuid, uuid, uuid, text) from public, anon;
revoke execute on function log_lead_activity(uuid, activity_kind, text, text, timestamptz, lead_temperature) from public, anon;
revoke execute on function take_over_lead(uuid) from public, anon;
revoke execute on function release_lead_to_ai(uuid, timestamptz) from public, anon;
revoke execute on function assign_lead(uuid, uuid) from public, anon;
