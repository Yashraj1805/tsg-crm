# TSG Group CRM — Blueprint

**What this is:** the plan for TSG's own AI-first CRM, covering Galaxy Toyota (GT), Hans Hyundai (HH) and Autocar Repair (ACR). It describes what will be built, how it works, and in what order.
**Status:** Phase 1 (foundation and demo) is in progress on branch `feature/phase-1-foundation`.
**Last updated:** 13 Oct 2026

---

## 1. Goals

1. **One CRM for the whole group.** Three companies share one system. Each company's staff see only their own company; TSG management sees all three.
2. **AI first, least human intervention.** Every new lead is called or messaged by an AI agent within minutes. People step in only when the AI hands a lead over: test drive booked, hot buyer, complaint, or customer asks for a person.
3. **Built for volume.** The target is **5 lakh (GT), 2 lakh (HH) and 80k (ACR) leads a month**, about 7.8 lakh in total. The system is sized for about **10 lakh records a month**.
4. **Replace Bitrix.** Keep what works in today's process, drop the clutter, and connect every lead source, phone system and AI agent directly.
5. **Match Salesforce-style capability:** configurable pipelines, automation rules, assignment rules, reports. Salesforce itself is not integrated for now.

## 2. Where we are starting from (Bitrix, Oct 2026)

These figures were read from the three Bitrix portals as aggregate counts only. No customer records were copied.

| | Leads per month (Mar–Sep 2026) | Active users | Pipelines in Bitrix |
|---|---|---|---|
| GT | 15k – 39k | 160 | Sales, Exchange, Finance, Service, Insurance, DCAC service, HF insurance |
| HH | 2k – 6k, plus bulk service imports (83k in July) | 117 | Sales, Exchange, Free service, Paid service, Capture, Insurance |
| ACR | 1.3k – 2.3k | 24 | First service, Repeat service, Cold calling, Vendor onboarding, B2B claims, BTL |

What this tells us:
- **Inbound calls are the top source in all three companies, and WhatsApp is second.** Phone-system and WhatsApp integration are therefore the most important integrations.
- **28–41% of leads end up as junk,** many of them duplicates. Merging duplicates at intake removes a large share of wasted calls.
- **Bitrix's "Warm" stage mostly means "could not reach the customer".** In the new CRM, the *stage* (where the lead is in the process) is kept separate from the *temperature* (hot / warm / cold).
- **The Bitrix setup carries a lot of clutter:**
  - duplicate fields (`[Back]`, `[Delete]`, the same reason field two or three times)
  - Toyota model lists copied into HH
  - about 100 fields from an unrelated billing-software template in GT's deals
  - a separate "reason" field for every stage
- **Today's targets are 15–20 times current volume.** The "lead" figure includes bulk calling lists (service due, insurance renewals), so bulk import and outbound campaigns matter as much as inbound enquiries.

## 3. Architecture

| Layer | Choice |
|---|---|
| App | Next.js 15 (App Router), TypeScript, Tailwind |
| Database / auth | Supabase (Postgres + Auth + Row Level Security), a **new project for TSG** |
| Hosting | Vercel (Mumbai region) or a VPS; Supabase paid plan with larger compute |
| AI calling | Rootle, Qcall (AI caller agents) |
| Chat | TSG's own AI chatbot, TSG's own WhatsApp platform |
| Telephony today | MCubes, Cloud Connect |
| Accounting | Zoho (Phase 4, ACR invoices) |

The codebase started from the VaayuTrip CRM shell. Only the login, UI kit and Supabase helpers were kept; all travel features were dropped. **VaayuTrip's repository and database are untouched.** The TSG app refuses to start without its own Supabase settings, so it can never fall back to another company's database.

## 4. How a lead flows (AI-first)

```
Lead source ──► Intake API ──► Queue ──► create_or_merge_lead
(Meta, Google, CarDekho,         │              │
 JustDial, OEM portal,           │   same customer + pipeline already open?
 website, chatbot, WhatsApp,     │      ├─ yes ► merged as a repeat enquiry (no duplicate)
 inbound call, Excel)            │      └─ no  ► new lead, numbered GT-2610-000123
                                 │
                                 ▼
                 Pipeline has an AI agent?  ──yes──► AI calls / messages within minutes
                                 │                         │
                                 no                        ▼
                                 │            AI posts the outcome (webhook)
                                 ▼                         │
                     Round-robin to a person    Outcome rule updates stage, reason,
                                                hot/warm/cold, next follow-up
                                                           │
                         ┌─────────────────────────────────┼───────────────────────────┐
                         ▼                                 ▼                           ▼
                Not reachable: retry later      Interested / later: nurture   Test drive, hot buyer,
                (after N attempts ► Lost,       (AI follows up on schedule)   complaint, wants a person
                 "No response")                                               ► HANDOFF to a person
                                                                                (round-robin, task +
                                                                                 notification + AI summary)
```

- **Who did what is always recorded.** Every activity carries `actor_type`: person, AI caller, AI chatbot, automation, integration or system. Reports show how much the AI handled.
- **The handoff queue ("Needs a person")** is the human work list. Each lead in it arrives with the AI's summary and the details it collected (model, budget, exchange, finance, timeline).
- **People can send a lead back to the AI** (for example "call me in 3 months") or take a lead over from it.

## 5. Data model (Phase 1)

| Table | Purpose |
|---|---|
| `companies`, `branches` | GT (11 showrooms, 5 service centres, bodyshop, insurance, U Trust), HH (showroom, 4 workshops, insurance, H-Promise), ACR (4 workshops) |
| `profiles` | Staff: role, company, branch, manager |
| `customers` | **One record per person across the whole group,** matched by normalised phone number. A company sees a customer once it has dealt with them. |
| `vehicles` | Registration number, VIN, make, model, sale date, odometer, service due, insurance expiry |
| `pipelines`, `stages`, `stage_reasons` | Configurable per company; each stage has one reason list |
| `leads` | One table for all pipelines: stage, temperature, source, campaign, interest, owner, AI handler, handoff, attempts, follow-up |
| `activities` | Every call, message, note, stage change and handoff. **Partitioned by month** (the largest table). |
| `tasks` | Follow-ups and handoff tasks |
| `lead_sources`, `vehicle_models` | Per-company lists |
| `assignment_pools`, `pool_members` | Round-robin assignment |
| `ai_agents`, `disposition_rules` | AI agents and how each call outcome changes a lead |
| `automation_rules` | "When X happens, do Y" rules (Salesforce-style) |
| `integrations`, `intake_queue` | API keys (stored hashed) and the incoming-lead queue |
| `lead_daily_stats` | Pre-computed dashboard numbers |
| `notifications`, `login_history` | — |

### Pipelines set up per company (editable by admins)

- **GT:** New Car Sales · Exchange / Used Car · Car Finance · Accessories · Service · Insurance Renewal
- **HH:** New Car Sales · Exchange / Used Car · Service · Insurance Renewal
- **ACR:** Service & Repair · Insurance Claim / Bodyshop (the 15-step claim flow) · B2B / Vendor Onboarding

Stage names are shared wherever the meaning is the same (Not Reachable, Follow-up, Appointment, Lost, Junk), so one AI outcome rule works in every pipeline.

## 6. Roles and access

| Role | Sees |
|---|---|
| Group Admin (TSG) | Everything, all companies |
| Company Admin | Whole company; manages staff, pipelines, rules, integrations |
| Sales Manager | Their branch (or the whole company if no branch) |
| Team Lead | Their own and their team's leads |
| Sales Consultant, Telecaller/CRE, Service Advisor, Technician, Insurance Exec, Finance Exec, Evaluator | Their own leads |
| Marketing, Accounts, Viewer | Whole company, read-focused |

Access is enforced **in the database** (Row Level Security), not just hidden in the UI:
- Stage, owner and AI handler can only change through logged actions, so every change has a history entry.
- The browser cannot act as an AI agent or integration.
- Nobody can promote themselves.

## 7. Integrations (APIs)

All integrations authenticate with an `x-api-key` header. Keys are created in **Settings → Integrations**, shown once, and stored only as a hash.

| Endpoint | Used by | What it does |
|---|---|---|
| `POST /api/intake` | Lead sources (Meta, Google, CarDekho, CarWale, JustDial, OEM portal, website, chatbot, WhatsApp, telephony) | Queues one or many leads; returns immediately |
| `GET /api/ai/due` | Rootle / Qcall dialers | The AI agent's work list: leads due a call now |
| `POST /api/ai/outcome` | Rootle / Qcall / chatbot / WhatsApp bot | The result of a call or chat: code, transcript, summary, extracted details |
| `GET /api/cron/process-intake` | Scheduler | Turns queued intake into leads |

Each provider's own result codes are mapped onto the CRM's standard outcome codes:
- **Unreachable:** `no_answer`, `busy`, `switched_off`
- **Follow-up:** `callback_requested`, `interested`, `details_shared`, `future_requirement`
- **Booked:** `appointment_booked`, `test_drive_booked`
- **Needs a person:** `hot_lead`, `wants_human`, `complaint`
- **Closed:** `not_interested`, `wrong_number`, `do_not_call`, and others

## 8. Scale design (about 10 lakh leads a month)

- **Activities** are partitioned by month and indexed per lead.
- **Dashboards** read daily rollups maintained by the database, so they never count crores of rows.
- **Every list** uses keyset pagination and an index matching its filter and sort order. No offset paging, and no "load the whole table".
- **Intake** goes through a queue, so ad-campaign bursts don't time out. The worker uses `SKIP LOCKED`, so several workers can run at once.
- **Duplicate handling:** a unique index guarantees only one open lead per customer per pipeline.
- **Round-robin assignment** uses `SKIP LOCKED`, so simultaneous leads go to different people.
- **Storage:** call recordings stay with the provider, and only the link is stored. Old leads will be archived after 24 months (Phase 5).

## 9. Phases

### Phase 1 — Foundation and demo *(built; waiting for a Supabase project to run live)*
- Database: everything in §5 and §6, with automated tests (`npm run test:db`). **Done.**
- Login (username or email), role-based navigation, group admin company switcher. **Done.**
- Dashboard (leads, AI share, handoffs, won/lost/junk, by source and pipeline; a personal view for front-line staff). **Done.**
- Leads list (filters, search, keyset paging), lead detail (timeline, stage/reason, log a call, follow-up, take over / release to AI, assign, tasks). **Done.**
- Pipeline board, "Needs a person" queue, My tasks, Customers (360° view across companies). **Done.**
- Excel / CSV import with automatic column mapping (Bitrix and portal exports). **Done.**
- Settings: team and pools, pipelines and stages, sources, automation rules, AI and outcome rules, integrations (API keys). **Done.**
- API endpoints in §7, plus an **AI call simulator** so the demo shows the full AI → handoff flow before Rootle and Qcall are connected. **Done.**
- Demo data: `npm run seed:demo` creates staff, pools, rules, about 1,000 leads and AI call histories for all three companies, spread over 30 days. **Done.**
- Still to do before calling Phase 1 finished: run it on the TSG Supabase project and walk through every screen with real logins.

### Phase 1b — AI automation, in demo mode *(built)*
Everything runs simulated (`DEMO_MODE=1`): no Rootle, Qcall, WhatsApp or AI-model account is needed, and no customer is contacted. Each piece uses the same rules and database functions the live providers will use, so going live means connecting providers, not rebuilding.
- **AI autopilot.** The CRM runs AI call rounds by itself (`/api/cron/ai-dispatch`, every 10 minutes):
  - only inside the company's calling hours (within TRAI's 09:00–21:00)
  - never calling do-not-call customers
  - every call opens with the recording disclosure
- **Autonomy controls** per company (AI control room):
  - autopilot on or off, calling hours, calls per round
  - whether the AI may close junk, and whether it may close a lead as lost (off by default: a person confirms first)
  - the human response target for handoffs
  - discounts, delivery dates and complaints always go to a person
- **Knowledge base** (Settings → Knowledge base): prices, offers, finance, service, insurance, FAQs, "never say" rules and call scripts.
  - The AI quotes only what is listed there.
  - An expired offer stops being quoted automatically.
- **Chatbot demo** (AI control room → Try the chatbot): type as a customer in English or Hinglish. The bot answers from the knowledge base, opens or merges the lead, logs both sides on the timeline, and hands over to a person when needed.
- **Lead score** (0–100) on every lead, from buying signals and reachability; a "Hottest first" sort on the leads list.
- **Next step** on every lead: what a person should do now, flagged when a handoff is past its response target.
- **AI control room:**
  - outcomes of AI calls (7 days, from a daily rollup)
  - handoffs over the response target
  - calls to listen to (too short, no summary, complaint)
  - integration health (sources gone silent, intake failures)
- The demo "brain" is keyword rules plus the knowledge base, kept behind one interface (`src/lib/ai/brain.ts`). A real model (e.g. Claude for chat) replaces it without changing screens or data.

### Phase 2 — Go live for leads
- Connect MCubes, Cloud Connect, Rootle, Qcall, the TSG chatbot and TSG WhatsApp. Needs each provider's API documentation.
- Lead intake from Meta, Google, CarDekho, CarWale, JustDial, 91Wheels and the website.
- Click-to-call, call recordings on the timeline, WhatsApp templates.
- SLA timers and escalations; pg_cron jobs (intake worker, monthly partitions).
- Switch GT and HH lead handling over from Bitrix (no history migration for now).

### Phase 3 — Sales depth, service and insurance campaigns
- Test drives (slots, vehicles, DL upload), bookings (order number, VIN allotment, colour), delivery, accessories.
- Exchange evaluation with the photo checklist; finance cases (bank, login, sanction, disbursal).
- Service-due campaigns generated from vehicle history (free services 1–4, paid service, by km and days), worked by AI callers.
- Insurance-renewal campaigns from policy expiry dates: preferred insurer, NCB, IDV, premium.

### Phase 4 — Autocar Repair full workshop
- Job cards, estimates, parts catalogue and inventory, labour, technician assignment.
- Insurance-claim workflow (survey, approval, re-inspection, delivery order).
- GST invoices and payments, **synced to Zoho**.
- B2B channels (agents, brokers, fleet, aggregators) with commission slabs.

### Phase 5 — Smarter AI and reporting
- Lead scoring, call quality checks on transcripts, next-best-action suggestions, forecasting.
- Conversion funnels per source, campaign and branch; AI-versus-human performance.
- Archiving, read replicas or reporting store if needed.
- Windows desktop app (the shell already exists from VaayuTrip).

## 10. Open items

| Item | Needed for |
|---|---|
| New Supabase project (URL and keys) for TSG | Running the demo live |
| API documentation: Rootle, Qcall, MCubes, Cloud Connect, TSG chatbot, TSG WhatsApp | Phase 2 |
| Toyota / Hyundai OEM portal export format or API | Phase 2 |
| Zoho organisation and API access | Phase 4 |
| Real branch staff lists and team structure | Go-live |
| Revoke the Bitrix webhooks used for this analysis | Now |

## 11. Working rules

- **No direct commits to `main`.** Every change goes on a feature branch with a pull request; only the repo owner merges (see `AGENTS.md`).
- Changes to login, roles, access rules, migrations or secrets need explicit approval before the PR.
- Secrets are never committed: `.env.local` is git-ignored and `.env.example` holds placeholders only.
