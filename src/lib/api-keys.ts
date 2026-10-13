import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Integration } from "@/lib/types/crm";

/**
 * API keys for integrations (lead sources, AI calling agents, the chatbot).
 *
 * Only the sha256 is stored; the key is shown once when it is created. A
 * leaked database therefore leaks no working keys.
 */
export function generateApiKey(): { key: string; hash: string; prefix: string } {
  const key = `tsg_live_${randomBytes(32).toString("base64url")}`;
  return { key, hash: hashApiKey(key), prefix: key.slice(0, 14) };
}

export function hashApiKey(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

/**
 * The active integration a request's `x-api-key` belongs to, for the given
 * purpose, or null. Uses the service role: the caller is a machine, not a
 * signed-in person.
 */
export async function integrationForRequest(
  req: Request,
  purpose: Integration["purpose"]
): Promise<Integration | null> {
  const key = req.headers.get("x-api-key")?.trim();
  if (!key || !key.startsWith("tsg_live_") || key.length > 200) return null;
  const admin = createAdminClient();
  const { data } = await admin
    .from("integrations")
    .select("*")
    .eq("api_key_hash", hashApiKey(key))
    .eq("purpose", purpose)
    .eq("active", true)
    .maybeSingle();
  if (!data) return null;
  // Best effort; never block the request on it.
  void admin.from("integrations").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  return data as Integration;
}
