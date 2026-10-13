# Rules for AI coding agents (Claude, Copilot, Cursor, Codex, etc.)

This file applies to any AI assistant working in this repository. If you are an AI agent reading
this, follow these rules before touching anything.

## No direct changes to `main`

- Never commit or push directly to `main`.
- All changes — no matter how small — go on a feature branch and are opened as a pull request.
- Never merge your own pull request. Only the repo owner merges.
- Do not delete branches, force-push, or rewrite history on `main`.

## Explicit approval required

- Before opening a PR, summarize the change in chat and get an explicit "yes" from the user first
  for anything touching: authentication, payments, Supabase RLS policies/migrations, staff
  role/permission logic, or production environment variables/secrets.
- If a request is ambiguous about scope, ask rather than guessing broadly across the codebase.

## Before you write code

- Read `docs/BLUEPRINT.md` (what is being built and why) and `docs/CONVENTIONS.md` (how).
- Run `npm run test:db` after any database change and `npm test` + `npm run typecheck` after code
  changes.

## Why this file exists

This is the TSG Group CRM (Galaxy Toyota, Hans Hyundai, Autocar Repair) — customer, lead and
staff data for live dealerships. Unreviewed direct writes to `main` are treated as a production
incident risk, not a convenience to route around.
