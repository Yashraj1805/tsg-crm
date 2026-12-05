-- Personal demo workspace. These records have no relationship to dealership
-- data, intake, calling, messaging, or scheduled work.
create table demo_sales_workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references profiles(id) on delete cascade
);

create table demo_sales_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references demo_sales_workspaces(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  industry text check (char_length(industry) <= 100),
  unique (workspace_id, id)
);

create table demo_sales_contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references demo_sales_workspaces(id) on delete cascade,
  account_id uuid,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  email text check (char_length(email) <= 254),
  job_title text check (char_length(job_title) <= 100),
  foreign key (workspace_id, account_id) references demo_sales_accounts(workspace_id, id),
  unique (workspace_id, account_id, id)
);
create index demo_sales_contacts_workspace_name on demo_sales_contacts (workspace_id, name, id);

create table demo_sales_deals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references demo_sales_workspaces(id) on delete cascade,
  account_id uuid not null,
  contact_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  stage text not null default 'new' check (stage in ('new', 'qualified', 'proposal', 'won', 'lost')),
  amount numeric(12, 2) check (amount >= 0 and amount <> 'NaN'::numeric),
  currency text not null default 'INR' check (currency in ('INR', 'USD', 'EUR', 'GBP')),
  expected_close date,
  foreign key (workspace_id, account_id) references demo_sales_accounts(workspace_id, id),
  foreign key (workspace_id, account_id, contact_id) references demo_sales_contacts(workspace_id, account_id, id)
);
create index demo_sales_deals_workspace_stage on demo_sales_deals (workspace_id, stage, id);

alter table demo_sales_workspaces enable row level security;
create policy demo_sales_owner on demo_sales_workspaces for select to authenticated
  using (owner_id = (select auth.uid()) and (select my_role()) is not null);
revoke all on demo_sales_workspaces from public, anon, authenticated;
grant select on demo_sales_workspaces to authenticated;

-- The workspace's own policy filters the subquery to the active owner.
do $$
declare
  table_name text;
begin
  foreach table_name in array array['demo_sales_accounts', 'demo_sales_contacts', 'demo_sales_deals']
  loop
    execute format('alter table %I enable row level security', table_name);
    execute format('revoke all on %I from public, anon, authenticated', table_name);
    execute format('grant select, insert, update on %I to authenticated', table_name);
    execute format(
      'create policy demo_sales_owner on %I for all to authenticated
       using (workspace_id in (select id from demo_sales_workspaces))
       with check (workspace_id in (select id from demo_sales_workspaces))',
      table_name
    );
  end loop;
end;
$$;

-- The first open creates one workspace and its fictional examples atomically.
create function create_demo_sales_workspace() returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  user_id uuid := auth.uid();
  workspace uuid;
  account uuid;
  contact uuid;
begin
  if user_id is null or my_role() is null then
    raise exception 'Sign in with an active CRM account' using errcode = '42501';
  end if;

  insert into demo_sales_workspaces (owner_id) values (user_id)
    on conflict (owner_id) do nothing returning id into workspace;
  if workspace is null then
    select id into workspace from demo_sales_workspaces where owner_id = user_id;
    return workspace;
  end if;

  insert into demo_sales_accounts (workspace_id, name, industry)
    values (workspace, 'Northstar Studio', 'Design services') returning id into account;
  insert into demo_sales_contacts (workspace_id, account_id, name, email, job_title)
    values (workspace, account, 'Mira Sen', 'mira@northstar.example', 'Operations lead') returning id into contact;
  insert into demo_sales_deals (workspace_id, account_id, contact_id, title, stage, amount, expected_close)
    values
      (workspace, account, contact, 'Client portal rollout', 'qualified', 85000, current_date + 14),
      (workspace, account, contact, 'Quarterly design support', 'proposal', 42000, current_date + 30);
  return workspace;
end;
$$;

revoke all on function create_demo_sales_workspace() from public, anon, authenticated;
grant execute on function create_demo_sales_workspace() to authenticated;
