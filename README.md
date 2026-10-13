# TSG Group CRM

AI-first CRM for **Galaxy Toyota**, **Hans Hyundai** and **Autocar Repair**: one system for sales, service,
insurance and workshop leads across the group, where AI agents answer every lead first and people step in
where it matters.

- **What is being built, and in what order:** [docs/BLUEPRINT.md](docs/BLUEPRINT.md)
- **How to write code here:** [docs/CONVENTIONS.md](docs/CONVENTIONS.md)
- **Rules for AI coding agents:** [AGENTS.md](AGENTS.md)

## Stack

Next.js 15 · TypeScript · Tailwind · Supabase (Postgres, Auth, Row Level Security).

## Getting started

```bash
npm install
cp .env.example .env.local      # fill in the TSG Supabase project's values
npm run dev                     # http://localhost:3000
```

### Database

On a **new** Supabase project, run the migrations in order (SQL editor or `supabase db push`):

```
supabase/migrations/0001_core_schema.sql      # tables, functions, RLS
supabase/migrations/0002_reference_data.sql   # companies, branches, pipelines, sources, models, AI rules
```

### Tests

```bash
npm test          # unit tests
npm run test:db   # database behaviour: runs the real migrations in PGlite (no Supabase needed)
npm run typecheck
```
