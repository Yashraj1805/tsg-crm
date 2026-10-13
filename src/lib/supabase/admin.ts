import { createClient as createSbClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types/database";
import { SUPABASE_URL } from "@/lib/supabase/config";

/**
 * Service-role Supabase client. SERVER ONLY. Bypasses Row Level Security.
 * Used for privileged admin operations: creating staff, processing intake,
 * lead intake, AI webhooks, staff creation. Requires SUPABASE_SERVICE_ROLE_KEY in the environment.
 */
export function createAdminClient() {
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();

  if (!serviceKey || serviceKey === "your-service-role-key-here") {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is not set. Add it in your environment (Vercel → Settings → Environment Variables) to enable registration and admin user management."
    );
  }

  // A valid Supabase key is plain ASCII (base64url + dots). If a copy-paste
  // introduced a smart quote / em dash / other non-ASCII character, the HTTP
  // header build throws a cryptic "ByteString" error — catch it early with a
  // clear, actionable message instead.
  if (/[^A-Za-z0-9._-]/.test(serviceKey)) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY contains invalid characters (likely a copy-paste issue — e.g. a smart quote or em dash). Re-copy the service_role key from Supabase → Settings → API using the copy button and paste it as plain text."
    );
  }

  return createSbClient<Database>(SUPABASE_URL, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
