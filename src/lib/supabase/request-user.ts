import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";

/**
 * The current user's id for this request. The middleware validates the session
 * with the auth server once per request and forwards the id as a header, so this
 * avoids a second network round-trip. Falls back to a real getUser() call if the
 * header isn't present (e.g. a context the middleware didn't run for).
 */
export async function requestUserId(): Promise<string | null> {
  try {
    const h = await headers();
    const id = h.get("x-tsg-user-id");
    if (id) return id;
  } catch {
    /* headers() unavailable — fall through to getUser */
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}
