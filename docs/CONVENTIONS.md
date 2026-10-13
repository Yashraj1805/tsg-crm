# TSG CRM — build conventions

Next.js 15 App Router + TypeScript + Tailwind + Supabase (`@supabase/ssr`). Path alias `@/` → `src/`.
Server Components by default; `"use client"` only for interactivity.

## The database is the gate
- Schema, functions and RLS: `supabase/migrations/0001_core_schema.sql`. Read the comments there before
  touching data. Reference data (companies, pipelines, stages...): `0002_reference_data.sql`.
- Every business row has `company_id`. RLS scopes reads to company / branch / team / own
  (`can_see_lead`, `lead_scope()`), and config writes to admins (`can_admin_company`).
- **Lead stage, owner and handler never change by a direct `update`** — a trigger rejects it. Use the
  functions: `move_lead_stage`, `assign_lead`, `take_over_lead`, `release_lead_to_ai`,
  `log_lead_activity`. Leads are created only by `create_or_merge_lead` (or `import_leads` for a batch).
- Functions that act for AI agents / integrations (`apply_call_outcome`, `process_intake_batch`,
  `ai_due_leads`, `handoff_lead`) are service-role only — call them with `createAdminClient()` from a
  route handler that has authenticated the caller, never with the user's client.
- Behaviour tests: `npm run test:db` (PGlite, real migrations). Add a test when you add a function.

## Supabase access
- Server component / action: `const supabase = await createClient()` from `@/lib/supabase/server` (RLS applies).
- Service role (bypasses RLS — server only, after your own authorization check): `createAdminClient()`
  from `@/lib/supabase/admin`.
- Types are not generated yet (`Database = any`). Row shapes live in `@/lib/types/crm`; cast to them.
  Embedded relations come back typed as arrays — read them with `embed<T>()` from `@/lib/utils`.

## Who is asking
- `requireUser()`, `requireAdmin()`, `requireRoles([...])` from `@/lib/auth` — call at the top of every
  page and server action.
- `activeCompanyId(s)` — the company the screen is about (null = all, group admin only).
- `getCompanyConfig(companyId)` + `indexConfig(cfg)` from `@/lib/crm-data` — pipelines with stages and
  reasons, sources, models, branches, staff, AI agents, and id → row maps for rendering.
- Role helpers and labels: `@/lib/roles` (`isAdminRole`, `assignableRoles`, `ROLE_LABELS`...).

## Server actions
- Live in `src/lib/actions/*-actions.ts`, start with `"use server"`, validate input with zod, return
  `ActionResult` (`{ ok: true, data? } | { ok: false, error }`) — never throw to the client.
- `revalidatePath(...)` after writes.

## UI
- Primitives in `@/components/ui/*` (button, card, input, textarea, label, badge, dialog, select, tabs,
  table, dropdown-menu, avatar, searchable-select). Toasts: `import { toast } from "sonner"`.
- CRM bits in `@/components/crm/chips` (`StageChip`, `TemperatureChip`, `HandlerChip`, `PageHeader`,
  `Empty`). Labels/colours in `@/lib/constants`. Formatting in `@/lib/utils` (`formatINR`, `formatCount`,
  `formatDate`, `formatDateTime`, `relativeTime`, `displayPhone`, `titleCase`, `cn`).
- Look: white cards (`rounded-xl border bg-white`), slate text, primary blue for actions, dense tables.
  Pages start with `<PageHeader title=... description=... />`.
- Lists that can grow past a few hundred rows page with keyset cursors (`@/lib/pagination`), never
  offset, and never fetch a whole table to count it.
- Indian formats: ₹ with lakh grouping, IST times, phones as `98100 00001`.

## Don't
- Don't add dependencies.
- Don't edit migrations, `src/lib/auth.ts`, `src/lib/supabase/*` or `src/components/ui/*` without a reason
  you can state in the PR.
