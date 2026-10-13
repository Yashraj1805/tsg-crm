-- =====================================================================
-- TSG CRM — reference data
--
-- Companies, branches, pipelines, stages, reasons, sources and models,
-- taken from the three Bitrix portals (Oct 2026) and cleaned up:
--   * Bitrix mixed "how keen" with "where in the process" (its "Warm"
--     stage mostly meant "could not reach them"). Here the stage is the
--     process step and hot/warm/cold is a separate field.
--   * Each stage has one reason list instead of a separate "X Reason"
--     field per stage, some of which existed two or three times.
--   * Stage names are shared across pipelines where the meaning is the
--     same (Not Reachable, Follow-up, Appointment, Lost, Junk), so one AI
--     outcome rule works in every pipeline.
-- Everything here is editable by company admins afterwards.
-- =====================================================================

insert into companies (code, name, brand) values
  ('GT', 'Galaxy Toyota', 'Toyota'),
  ('HH', 'Hans Hyundai', 'Hyundai'),
  ('ACR', 'Autocar Repair', 'Multi-brand');

insert into branches (company_id, name, kind, city)
select c.id, b.name, b.kind::branch_kind, 'Delhi'
from companies c
join (values
  ('GT', 'Motinagar Showroom', 'showroom'),
  ('GT', 'Dwarka Showroom', 'showroom'),
  ('GT', 'Lajpat Nagar Showroom', 'showroom'),
  ('GT', 'Shalimar Place Showroom', 'showroom'),
  ('GT', 'Chattarpur Showroom', 'showroom'),
  ('GT', 'Narela Showroom', 'showroom'),
  ('GT', 'Okhla Showroom', 'showroom'),
  ('GT', 'Najafgarh Showroom', 'showroom'),
  ('GT', 'Mundka Showroom', 'showroom'),
  ('GT', 'Gokulpuri Showroom', 'showroom'),
  ('GT', 'Rajapuri Showroom', 'showroom'),
  ('GT', 'Motinagar Service', 'workshop'),
  ('GT', 'Okhla Service', 'workshop'),
  ('GT', 'Azadpur Service', 'workshop'),
  ('GT', 'Kundli Service', 'workshop'),
  ('GT', 'Narela Service', 'workshop'),
  ('GT', 'Motinagar Bodyshop', 'bodyshop'),
  ('GT', 'Motinagar Insurance', 'insurance_desk'),
  ('GT', 'U Trust Motinagar', 'used_car'),
  ('HH', 'Motinagar Showroom', 'showroom'),
  ('HH', 'Motinagar Service', 'workshop'),
  ('HH', 'Naraina Service', 'workshop'),
  ('HH', 'Badli Service', 'workshop'),
  ('HH', 'Zakhira Service', 'workshop'),
  ('HH', 'Motinagar Insurance', 'insurance_desk'),
  ('HH', 'H-Promise Motinagar', 'used_car'),
  ('ACR', 'Motinagar Workshop', 'workshop'),
  ('ACR', 'Okhla Workshop', 'workshop'),
  ('ACR', 'Gurgaon Workshop', 'workshop'),
  ('ACR', 'Noida Workshop', 'workshop')
) as b(code, name, kind) on b.code = c.code;

-- Gurgaon and Noida are not in Delhi.
update branches set city = 'Gurugram' where name = 'Gurgaon Workshop';
update branches set city = 'Noida' where name = 'Noida Workshop';

-- AI agents. Group-wide; each pipeline picks one below. Credentials and
-- provider settings go in config once the integrations are connected.
insert into ai_agents (company_id, name, provider, kind) values
  (null, 'Rootle AI Caller', 'rootle', 'ai_caller'),
  (null, 'Qcall AI Caller', 'qcall', 'ai_caller'),
  (null, 'TSG Chatbot', 'own_chatbot', 'ai_chatbot'),
  (null, 'TSG WhatsApp Bot', 'own_whatsapp', 'ai_chatbot');

insert into lead_sources (company_id, code, name, channel, sort)
select c.id, s.code, s.name, s.channel, s.sort
from companies c
cross join (values
  ('inbound_call', 'Inbound Call', 'telephony', 10),
  ('missed_call', 'Missed Call', 'telephony', 20),
  ('whatsapp', 'WhatsApp', 'whatsapp', 30),
  ('chatbot', 'Website Chatbot', 'chatbot', 40),
  ('web_form', 'Website Form', 'digital', 50),
  ('landing_page', 'Landing Page', 'digital', 60),
  ('google_ads', 'Google Ads', 'digital', 70),
  ('meta_lead_ads', 'Meta Lead Ads', 'digital', 80),
  ('instagram', 'Instagram DM / Comment', 'digital', 90),
  ('facebook', 'Facebook DM / Comment', 'digital', 100),
  ('cardekho', 'CarDekho', 'portal', 110),
  ('carwale', 'CarWale', 'portal', 120),
  ('justdial', 'JustDial', 'portal', 130),
  ('wheels91', '91Wheels', 'portal', 140),
  ('oem_portal', 'OEM Portal (Toyota / HMIL)', 'oem', 150),
  ('walk_in', 'Walk-in', 'offline', 160),
  ('referral', 'Referral', 'referral', 170),
  ('repeat_customer', 'Repeat Customer', 'referral', 180),
  ('event', 'Event / Mall Activity', 'event', 190),
  ('self_generated', 'Self Generated (SC Own)', 'offline', 200),
  ('service_due', 'Service Due Campaign', 'import', 210),
  ('insurance_renewal', 'Insurance Renewal Campaign', 'import', 220),
  ('bulk_import', 'Bulk Import', 'import', 230),
  ('b2b_partner', 'B2B Partner', 'referral', 240)
) as s(code, name, channel, sort);

insert into vehicle_models (company_id, make, model, segment, fuel_types, sort)
select c.id, m.make, m.model, m.segment, m.fuels, m.sort
from companies c
join (values
  ('GT', 'Toyota', 'Glanza', 'Hatchback', array['Petrol', 'CNG'], 10),
  ('GT', 'Toyota', 'Urban Cruiser Taisor', 'Compact SUV', array['Petrol', 'CNG'], 20),
  ('GT', 'Toyota', 'Rumion', 'MPV', array['Petrol', 'CNG'], 30),
  ('GT', 'Toyota', 'Urban Cruiser Hyryder', 'SUV', array['Petrol', 'Hybrid', 'CNG'], 40),
  ('GT', 'Toyota', 'Urban Cruiser Ebella', 'SUV', array['Electric'], 50),
  ('GT', 'Toyota', 'Innova Crysta', 'MPV', array['Diesel'], 60),
  ('GT', 'Toyota', 'Innova Hycross', 'MPV', array['Petrol', 'Hybrid'], 70),
  ('GT', 'Toyota', 'Fortuner', 'SUV', array['Petrol', 'Diesel'], 80),
  ('GT', 'Toyota', 'Legender', 'SUV', array['Diesel'], 90),
  ('GT', 'Toyota', 'Hilux', 'Pickup', array['Diesel'], 100),
  ('GT', 'Toyota', 'Camry', 'Sedan', array['Hybrid'], 110),
  ('GT', 'Toyota', 'Land Cruiser 300', 'SUV', array['Diesel'], 120),
  ('GT', 'Toyota', 'Vellfire', 'MPV', array['Hybrid'], 130),
  ('HH', 'Hyundai', 'Grand i10 Nios', 'Hatchback', array['Petrol', 'CNG'], 10),
  ('HH', 'Hyundai', 'i20', 'Hatchback', array['Petrol'], 20),
  ('HH', 'Hyundai', 'i20 N Line', 'Hatchback', array['Petrol'], 30),
  ('HH', 'Hyundai', 'Aura', 'Sedan', array['Petrol', 'CNG'], 40),
  ('HH', 'Hyundai', 'Exter', 'Micro SUV', array['Petrol', 'CNG'], 50),
  ('HH', 'Hyundai', 'Venue', 'Compact SUV', array['Petrol', 'Diesel'], 60),
  ('HH', 'Hyundai', 'Venue N Line', 'Compact SUV', array['Petrol'], 70),
  ('HH', 'Hyundai', 'Verna', 'Sedan', array['Petrol'], 80),
  ('HH', 'Hyundai', 'Creta', 'SUV', array['Petrol', 'Diesel'], 90),
  ('HH', 'Hyundai', 'Creta N Line', 'SUV', array['Petrol'], 100),
  ('HH', 'Hyundai', 'Creta Electric', 'SUV', array['Electric'], 110),
  ('HH', 'Hyundai', 'Alcazar', 'SUV', array['Petrol', 'Diesel'], 120),
  ('HH', 'Hyundai', 'Tucson', 'SUV', array['Petrol', 'Diesel'], 130),
  ('HH', 'Hyundai', 'Ioniq 5', 'SUV', array['Electric'], 140)
) as m(code, make, model, segment, fuels, sort) on m.code = c.code;

-- ---------------------------------------------------------------------
-- Pipelines, stages and reasons
-- ---------------------------------------------------------------------
create function seed_pipeline(
  p_company text, p_kind pipeline_kind, p_name text, p_sort int, p_ai text, p_stages jsonb
) returns void language plpgsql as $$
declare
  v_pipeline uuid;
  v_stage uuid;
  s jsonb;
  i int := 0;
  j int;
  rl text;
begin
  insert into pipelines (company_id, kind, name, sort, default_ai_agent_id)
  values ((select id from companies where code = p_company), p_kind, p_name, p_sort,
          (select id from ai_agents where name = p_ai))
  returning id into v_pipeline;

  for s in select * from jsonb_array_elements(p_stages) loop
    i := i + 1;
    insert into stages (pipeline_id, name, category, sort, is_handoff)
    values (v_pipeline, s->>'n', coalesce(s->>'c', 'open')::stage_category, i * 10,
            coalesce((s->>'h')::boolean, false))
    returning id into v_stage;
    j := 0;
    for rl in select jsonb_array_elements_text(coalesce(s->'r', '[]')) loop
      j := j + 1;
      insert into stage_reasons (stage_id, label, sort) values (v_stage, rl, j * 10);
    end loop;
  end loop;
end $$;

do $$
declare
  nr jsonb := '["Ringing, no response", "Busy", "Switched off", "Call disconnected", "Not reachable"]';
  junk jsonb := '["Wrong number", "Invalid lead", "Duplicate", "Outside area", "Spam", "Job enquiry", "Do not call", "Test lead"]';
  sales_fu jsonb := '["Price shared", "Brochure sent", "Callback due", "Visit pending", "EMI shared", "Exchange discussion", "Family discussion", "Loan file in progress", "Scheme shared", "Needs it later"]';
  sales_appt jsonb := '["Showroom visit booked", "Home visit booked", "Walk-in done", "Token taken", "Booking form shared"]';
  sales_td jsonb := '["Showroom test drive", "Home test drive", "Test drive done"]';
  sales_booked jsonb := '["Booking done", "Full payment", "Loan cleared", "VIN allotted"]';
  sales_lost jsonb := '["Price issue", "No response", "Bought another brand", "Lost to co-dealer", "Delayed decision", "Loan rejected", "Plan postponed", "Out of territory", "Not interested"]';
  svc_fu jsonb := '["Callback due", "Customer out of station", "Will confirm date", "Estimate shared", "Needs it later"]';
  svc_appt jsonb := '["Pickup & drop", "Self drive-in", "Towing"]';
  svc_lost jsonb := '["Already serviced elsewhere", "Vehicle sold", "Distance from workshop", "Dissatisfied with last service", "Stolen / total loss", "Out of station", "No requirement now", "Price too high", "Not interested", "No response"]';
  ins_fu jsonb := '["Callback due", "Quotation requested", "Discount requested", "Payment confirmation pending", "Old policy copy requested", "Needs it later"]';
  ins_lost jsonb := '["Renewed elsewhere / online", "Vehicle sold", "Price too high", "Dissatisfied", "Stolen / total loss", "Not interested", "No response"]';

  new_car jsonb;
  used_car jsonb;
  service jsonb;
  insurance jsonb;
begin
  new_car := jsonb_build_array(
    jsonb_build_object('n', 'New'),
    jsonb_build_object('n', 'Not Reachable', 'r', nr),
    jsonb_build_object('n', 'Contacted'),
    jsonb_build_object('n', 'Follow-up', 'r', sales_fu),
    jsonb_build_object('n', 'Appointment', 'h', true, 'r', sales_appt),
    jsonb_build_object('n', 'Test Drive', 'h', true, 'r', sales_td),
    jsonb_build_object('n', 'Booked', 'c', 'won', 'r', sales_booked),
    jsonb_build_object('n', 'Delivered', 'c', 'won', 'r', '["Car delivered"]'::jsonb),
    jsonb_build_object('n', 'Lost', 'c', 'lost', 'r', sales_lost),
    jsonb_build_object('n', 'Junk', 'c', 'junk', 'r', junk));

  used_car := jsonb_build_array(
    jsonb_build_object('n', 'New'),
    jsonb_build_object('n', 'Not Reachable', 'r', nr),
    jsonb_build_object('n', 'Follow-up', 'r', sales_fu),
    jsonb_build_object('n', 'Evaluation Scheduled', 'h', true, 'r', '["Home evaluation", "Showroom evaluation"]'::jsonb),
    jsonb_build_object('n', 'Evaluation Done'),
    jsonb_build_object('n', 'Offer Made'),
    jsonb_build_object('n', 'Purchased', 'c', 'won'),
    jsonb_build_object('n', 'Lost', 'c', 'lost', 'r', sales_lost),
    jsonb_build_object('n', 'Junk', 'c', 'junk', 'r', junk));

  service := jsonb_build_array(
    jsonb_build_object('n', 'New'),
    jsonb_build_object('n', 'Not Reachable', 'r', nr),
    jsonb_build_object('n', 'Follow-up', 'r', svc_fu),
    jsonb_build_object('n', 'Appointment', 'r', svc_appt),
    jsonb_build_object('n', 'Vehicle Reported', 'h', true),
    jsonb_build_object('n', 'Service Done', 'c', 'won'),
    jsonb_build_object('n', 'Lost', 'c', 'lost', 'r', svc_lost),
    jsonb_build_object('n', 'Junk', 'c', 'junk', 'r', junk));

  insurance := jsonb_build_array(
    jsonb_build_object('n', 'New'),
    jsonb_build_object('n', 'Not Reachable', 'r', nr),
    jsonb_build_object('n', 'Follow-up', 'r', ins_fu),
    jsonb_build_object('n', 'Quotation Sent'),
    jsonb_build_object('n', 'Payment Pending', 'h', true),
    jsonb_build_object('n', 'Policy Issued', 'c', 'won'),
    jsonb_build_object('n', 'Lost', 'c', 'lost', 'r', ins_lost),
    jsonb_build_object('n', 'Junk', 'c', 'junk', 'r', junk));

  -- Galaxy Toyota
  perform seed_pipeline('GT', 'new_car', 'New Car Sales', 10, 'Rootle AI Caller', new_car);
  perform seed_pipeline('GT', 'used_car', 'Exchange / Used Car', 20, 'Rootle AI Caller', used_car);
  perform seed_pipeline('GT', 'finance', 'Car Finance', 30, null, jsonb_build_array(
    jsonb_build_object('n', 'New'),
    jsonb_build_object('n', 'Follow-up', 'r', '["Callback due", "EMI shared", "Documents requested"]'::jsonb),
    jsonb_build_object('n', 'Documents Pending'),
    jsonb_build_object('n', 'Loan Login'),
    jsonb_build_object('n', 'Sanctioned'),
    jsonb_build_object('n', 'Disbursed', 'c', 'won'),
    jsonb_build_object('n', 'Lost', 'c', 'lost', 'r', '["Loan rejected", "Own finance arranged", "Not interested", "No response"]'::jsonb),
    jsonb_build_object('n', 'Junk', 'c', 'junk', 'r', junk)));
  perform seed_pipeline('GT', 'accessories', 'Accessories', 40, null, jsonb_build_array(
    jsonb_build_object('n', 'New'),
    jsonb_build_object('n', 'Follow-up', 'r', '["Brochure shared", "Details given", "Will decide at PDI"]'::jsonb),
    jsonb_build_object('n', 'Quoted'),
    jsonb_build_object('n', 'Booked', 'c', 'won'),
    jsonb_build_object('n', 'Lost', 'c', 'lost', 'r', '["Price issue", "Not interested", "No response"]'::jsonb),
    jsonb_build_object('n', 'Junk', 'c', 'junk', 'r', junk)));
  perform seed_pipeline('GT', 'service', 'Service', 50, 'Qcall AI Caller', service);
  perform seed_pipeline('GT', 'insurance', 'Insurance Renewal', 60, 'Rootle AI Caller', insurance);

  -- Hans Hyundai
  perform seed_pipeline('HH', 'new_car', 'New Car Sales', 10, 'Qcall AI Caller', new_car);
  perform seed_pipeline('HH', 'used_car', 'Exchange / Used Car', 20, 'Qcall AI Caller', used_car);
  perform seed_pipeline('HH', 'service', 'Service', 30, 'Qcall AI Caller', service);
  perform seed_pipeline('HH', 'insurance', 'Insurance Renewal', 40, 'Qcall AI Caller', insurance);

  -- Autocar Repair
  perform seed_pipeline('ACR', 'service', 'Service & Repair', 10, 'Rootle AI Caller', service);
  perform seed_pipeline('ACR', 'bodyshop', 'Insurance Claim / Bodyshop', 20, null, jsonb_build_array(
    jsonb_build_object('n', 'New'),
    jsonb_build_object('n', 'Documentation'),
    jsonb_build_object('n', 'Claim Intimation'),
    jsonb_build_object('n', 'Survey'),
    jsonb_build_object('n', 'Approval'),
    jsonb_build_object('n', 'Parts Ordered'),
    jsonb_build_object('n', 'Work in Progress'),
    jsonb_build_object('n', 'Work Done'),
    jsonb_build_object('n', 'Re-inspection'),
    jsonb_build_object('n', 'Delivery Order'),
    jsonb_build_object('n', 'Delivered', 'c', 'won'),
    jsonb_build_object('n', 'Lost', 'c', 'lost', 'r', '["Claim rejected", "Customer took vehicle elsewhere", "Total loss", "No response"]'::jsonb),
    jsonb_build_object('n', 'Junk', 'c', 'junk', 'r', junk)));
  perform seed_pipeline('ACR', 'b2b', 'B2B / Vendor Onboarding', 30, null, jsonb_build_array(
    jsonb_build_object('n', 'New Application'),
    jsonb_build_object('n', 'Reviewing'),
    jsonb_build_object('n', 'Waiting for Data'),
    jsonb_build_object('n', 'Onboarded', 'c', 'won'),
    jsonb_build_object('n', 'Lost', 'c', 'lost', 'r', '["Terms not agreed", "Documents incomplete", "No response"]'::jsonb),
    jsonb_build_object('n', 'Junk', 'c', 'junk', 'r', junk)));
end $$;

drop function seed_pipeline(text, pipeline_kind, text, int, text, jsonb);

-- ---------------------------------------------------------------------
-- What an AI call / chat outcome does to a lead (group defaults).
--
-- Providers' own result codes get mapped onto these. A rule names a stage;
-- a pipeline without a stage of that name leaves the lead where it is but
-- still applies the rest (temperature, follow-up, handoff).
-- ---------------------------------------------------------------------
insert into disposition_rules
  (code, label, target_stage_name, reason_label, set_temperature, followup_minutes, counts_as_attempt, handoff, mark_dnd)
values
  ('no_answer',          'No answer',                     'Not Reachable', 'Ringing, no response', null,   null,  true,  false, false),
  ('busy',               'Busy',                          'Not Reachable', 'Busy',                 null,   60,    true,  false, false),
  ('switched_off',       'Switched off',                  'Not Reachable', 'Switched off',         null,   180,   true,  false, false),
  ('call_disconnected',  'Call disconnected',             'Not Reachable', 'Call disconnected',    null,   30,    true,  false, false),
  ('callback_requested', 'Asked to call back',            'Follow-up',     'Callback due',         null,   120,   false, false, false),
  ('interested',         'Interested',                    'Contacted',     null,                   'warm', 1440,  false, false, false),
  ('details_shared',     'Details / price shared',        'Follow-up',     'Price shared',         'warm', 1440,  false, false, false),
  ('future_requirement', 'Needs it later',                'Follow-up',     'Needs it later',       'cold', 43200, false, false, false),
  ('hot_lead',           'Hot — ready to talk to a person', null,          null,                   'hot',  null,  false, true,  false),
  ('appointment_booked', 'Appointment booked',            'Appointment',   null,                   'hot',  null,  false, false, false),
  ('test_drive_booked',  'Test drive booked',             'Test Drive',    'Showroom test drive',  'hot',  null,  false, false, false),
  ('evaluation_booked',  'Evaluation booked',             'Evaluation Scheduled', null,            'hot',  null,  false, false, false),
  ('wants_human',        'Customer asked for a person',   null,            null,                   null,   null,  false, true,  false),
  ('language_barrier',   'Language barrier',              null,            null,                   null,   null,  false, true,  false),
  ('complaint',          'Complaint — needs a person',    null,            null,                   null,   null,  false, true,  false),
  ('not_interested',     'Not interested',                'Lost',          'Not interested',       'cold', null,  false, false, false),
  ('serviced_elsewhere', 'Already serviced elsewhere',    'Lost',          'Already serviced elsewhere', null, null, false, false, false),
  ('renewed_elsewhere',  'Renewed elsewhere',             'Lost',          'Renewed elsewhere / online', null, null, false, false, false),
  ('vehicle_sold',       'Vehicle sold',                  'Lost',          'Vehicle sold',         null,   null,  false, false, false),
  ('wrong_number',       'Wrong number',                  'Junk',          'Wrong number',         null,   null,  false, false, false),
  ('duplicate',          'Duplicate',                     'Junk',          'Duplicate',            null,   null,  false, false, false),
  ('do_not_call',        'Do not call',                   'Junk',          'Do not call',          null,   null,  false, false, true);
