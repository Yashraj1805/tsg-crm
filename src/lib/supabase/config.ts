/**
 * Public Supabase connection config.
 *
 * Deliberately has no fallback project. The codebase this CRM grew out of fell
 * back to another company's live database when the variables were missing; a
 * missing variable here must fail loudly instead of quietly writing TSG's
 * customers somewhere else.
 */
function required(name: string, value: string | undefined): string {
  const v = (value ?? "").trim();
  if (!v) {
    throw new Error(
      `${name} is not set. Copy .env.example to .env.local and fill in the TSG Supabase project's values.`
    );
  }
  return v;
}

// Read with literal `process.env.X` so Next inlines them into the browser bundle.
export const SUPABASE_URL = required(
  "NEXT_PUBLIC_SUPABASE_URL",
  process.env.NEXT_PUBLIC_SUPABASE_URL
);

export const SUPABASE_ANON_KEY = required(
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
);
