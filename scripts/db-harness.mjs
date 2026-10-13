// Runs the real migrations in PGlite (Postgres compiled to WASM) with just
// enough of Supabase around them -- the auth schema, the anon /
// authenticated / service_role roles and their default grants -- to test the
// schema, functions and RLS without a Supabase project.
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;

  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$
    select nullif(current_setting('request.jwt.claim.role', true), '') $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on all functions in schema auth to anon, authenticated, service_role;

  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;

export async function createDb() {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  const dir = join(root, "supabase", "migrations");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    try {
      await db.exec(readFileSync(join(dir, f), "utf8"));
    } catch (e) {
      e.message = `${f}: ${e.message}`;
      throw e;
    }
  }
  return db;
}

/** Run `fn` as a signed-in user (role authenticated) or as service_role. */
export async function as(db, who, fn) {
  return db.transaction(async (tx) => {
    if (who === "service") {
      await tx.exec(`set local role service_role;
        select set_config('request.jwt.claim.role', 'service_role', true);
        select set_config('request.jwt.claim.sub', '', true);`);
    } else if (who === "anon") {
      await tx.exec(`set local role anon;
        select set_config('request.jwt.claim.role', 'anon', true);
        select set_config('request.jwt.claim.sub', '', true);`);
    } else {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true),
                             set_config('request.jwt.claim.role', 'authenticated', true)`, [who]);
      await tx.exec(`set local role authenticated;`);
    }
    return fn(tx);
  });
}

let n = 0;
/** Creates an auth user + profile directly (as the superuser). */
export async function makeUser(db, { role, company, branch = null, manager = null, name }) {
  n += 1;
  const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `u${n}@tsg.test`]);
  await db.query(
    `insert into profiles (id, username, full_name, role, company_id, branch_id, manager_id)
     values ($1, $2, $3, $4,
       (select id from companies where code = $5),
       (select id from branches where name = $6 and company_id = (select id from companies where code = $5)),
       $7)`,
    [id, `user${n}`, name ?? `User ${n}`, role, company, branch, manager]
  );
  return id;
}
