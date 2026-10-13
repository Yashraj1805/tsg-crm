"use server";

import { headers, cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { COMPANY_COOKIE, getSessionUser } from "@/lib/auth";
import type { ActionResult } from "@/lib/types/crm";

const signInSchema = z.object({
  username: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(200),
});

/**
 * Sign in by username or email.
 *
 * The username -> email lookup happens here on the server. The old CRM did
 * it with a database function open to anonymous callers, which let anyone
 * turn a username into a staff email address.
 */
export async function signIn(input: { username: string; password: string }): Promise<ActionResult> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Enter your username and password." };
  const { username, password } = parsed.data;

  let email = username;
  if (!username.includes("@")) {
    const { data } = await createAdminClient()
      .from("profiles")
      .select("email, active")
      .ilike("username", username.replace(/[%_\\]/g, "\\$&"))
      .maybeSingle();
    if (!data?.email || !data.active) return { ok: false, error: "Invalid username or password." };
    email = data.email;
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) return { ok: false, error: "Invalid username or password." };

  const { data: profile } = await supabase
    .from("profiles")
    .select("active")
    .eq("id", data.user.id)
    .maybeSingle();
  if (!profile?.active) {
    await supabase.auth.signOut();
    return { ok: false, error: "This account is not active. Ask your admin." };
  }

  const h = await headers();
  await supabase.from("login_history").insert({
    profile_id: data.user.id,
    ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    user_agent: h.get("user-agent")?.slice(0, 300) ?? null,
  });
  return { ok: true };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  (await cookies()).delete(COMPANY_COOKIE);
  redirect("/login");
}

/** Group admin's company picker ("all" = every company). */
export async function setActiveCompany(companyId: string) {
  const s = await getSessionUser();
  if (s?.profile.role !== "group_admin") return;
  if (companyId !== "all" && !/^[0-9a-f-]{36}$/i.test(companyId)) return;
  (await cookies()).set(COMPANY_COOKIE, companyId, { httpOnly: true, sameSite: "lax", path: "/" });
}

export async function changePassword(input: { password: string }): Promise<ActionResult> {
  if (!(await getSessionUser())) return { ok: false, error: "Sign in again." };
  if (!input.password || input.password.length < 8) {
    return { ok: false, error: "Use at least 8 characters." };
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: input.password });
  return error ? { ok: false, error: error.message } : { ok: true };
}
