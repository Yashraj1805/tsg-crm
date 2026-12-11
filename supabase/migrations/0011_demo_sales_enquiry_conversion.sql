-- Enable individual sales without weakening workspace/contact checks.
alter table demo_sales_contacts
  add constraint demo_sales_contacts_workspace_id_key unique (workspace_id, id);
alter table demo_sales_deals
  alter column account_id drop not null,
  add constraint demo_sales_deals_contact_workspace_fk
    foreign key (workspace_id, contact_id) references demo_sales_contacts(workspace_id, id),
  add constraint demo_sales_deals_has_customer check (account_id is not null or contact_id is not null);

-- This queue contains only pre-qualified fictional enquiries.
create table demo_sales_enquiries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references demo_sales_workspaces(id) on delete cascade,
  example_key text not null,
  title text not null,
  contact_id uuid not null,
  source text not null,
  enquired_at timestamptz,
  recorded_at timestamptz not null default now(),
  deal_id uuid unique,
  converted_at timestamptz,
  unique (workspace_id, example_key),
  foreign key (workspace_id, contact_id) references demo_sales_contacts(workspace_id, id),
  foreign key (workspace_id, deal_id) references demo_sales_deals(workspace_id, id) on delete cascade,
  check ((deal_id is null) = (converted_at is null))
);

alter table demo_sales_enquiries enable row level security;
revoke all on demo_sales_enquiries from public, anon, authenticated;
grant select on demo_sales_enquiries to authenticated;
create policy demo_sales_enquiries_read on demo_sales_enquiries for select to authenticated
  using (workspace_id in (select id from demo_sales_workspaces));

-- Serialize the optional seed operation per workspace, including older workspaces.
create function seed_demo_sales_enquiries() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  workspace uuid;
  business uuid;
  business_contact uuid;
  individual uuid;
begin
  select w.id into workspace from demo_sales_workspaces w
    where w.owner_id = auth.uid() and my_role() is not null
    for update;
  if workspace is null then
    raise exception 'Open your demo workspace first' using errcode = '42501';
  end if;
  if exists (select 1 from demo_sales_enquiries where workspace_id = workspace) then
    return;
  end if;

  insert into demo_sales_accounts (workspace_id, name, industry)
    values (workspace, 'Harbor Workshop', 'Design services') returning id into business;
  insert into demo_sales_contacts (workspace_id, account_id, name, email)
    values (workspace, business, 'Riya Varma', 'riya@harbor.example') returning id into business_contact;
  insert into demo_sales_contacts (workspace_id, name, email)
    values (workspace, 'Dev Malik', 'dev@example.test') returning id into individual;

  insert into demo_sales_enquiries (workspace_id, example_key, title, contact_id, source, enquired_at)
    values
      (workspace, 'business', 'Harbor workspace setup', business_contact, 'Fictional website enquiry', now() - interval '90 minutes'),
      (workspace, 'individual', 'Personal design consultation', individual, 'Fictional referral', null);
end;
$$;

-- The row lock makes creation and provenance linking atomic, even for retries.
create function convert_demo_sales_enquiry(p_enquiry uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  enquiry demo_sales_enquiries%rowtype;
  account uuid;
  deal uuid;
begin
  select e.* into enquiry
    from demo_sales_enquiries e
    join demo_sales_workspaces w on w.id = e.workspace_id
    where e.id = p_enquiry and w.owner_id = auth.uid() and my_role() is not null
    for update of e;

  if not found then
    raise exception 'Enquiry is unavailable' using errcode = '42501';
  end if;
  if enquiry.deal_id is not null then
    return enquiry.deal_id;
  end if;

  select c.account_id into account from demo_sales_contacts c
    where c.workspace_id = enquiry.workspace_id and c.id = enquiry.contact_id
    for share;

  insert into demo_sales_deals (workspace_id, account_id, contact_id, title, stage)
    values (enquiry.workspace_id, account, enquiry.contact_id, enquiry.title, 'qualified')
    returning id into deal;

  update demo_sales_enquiries set deal_id = deal, converted_at = now() where id = enquiry.id;
  return deal;
end;
$$;

revoke all on function seed_demo_sales_enquiries() from public, anon, authenticated;
revoke all on function convert_demo_sales_enquiry(uuid) from public, anon, authenticated;
grant execute on function seed_demo_sales_enquiries() to authenticated;
grant execute on function convert_demo_sales_enquiry(uuid) to authenticated;
