import "server-only";

import { cache } from "react";
import { headers, cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isAdminRole } from "@/lib/roles";
import type { AppRole, Company, Profile } from "@/lib/types/crm";

export type SessionUser = {
  id: string;
  email: string | null;
  profile: Profile;
  company: Company | null; // null for the group admin
};

/**
 * The signed-in person and their profile, once per request.
 *
 * The middleware has already validated the session with the auth server and
 * forwarded the user id as a header, so this skips a second round trip.
 */
export const getSessionUser = cache(async function getSessionUser(): Promise<SessionUser | null> {
  const supabase = await createClient();

  let userId: string | null = null;
  let email: string | null = null;
  try {
    const h = await headers();
    userId = h.get("x-tsg-user-id");
    email = h.get("x-tsg-user-email");
  } catch {
    /* outside a request */
  }
  if (!userId) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;
    userId = user.id;
    email = user.email ?? null;
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("*, company:companies(*)")
    .eq("id", userId)
    .single();
  if (!profile || !profile.active) return null;

  const { company, ...rest } = profile as Profile & { company: Company | null };
  return { id: userId, email, profile: rest, company };
});

export async function requireUser(): Promise<SessionUser> {
  const s = await getSessionUser();
  if (!s) redirect("/login");
  return s;
}

export async function requireRoles(roles: AppRole[]): Promise<SessionUser> {
  const s = await requireUser();
  if (!roles.includes(s.profile.role)) redirect("/crm");
  return s;
}

export async function requireAdmin(): Promise<SessionUser> {
  const s = await requireUser();
  if (!isAdminRole(s.profile.role)) redirect("/crm");
  return s;
}

const COMPANY_COOKIE = "tsg_company";

/**
 * Which company the screen is about.
 *
 * Everyone but the group admin is fixed to their own company. The group
 * admin picks one in the sidebar (stored in a cookie), or "all" -- returned
 * as null, meaning no company filter.
 */
export async function activeCompanyId(s: SessionUser): Promise<string | null> {
  if (s.profile.role !== "group_admin") return s.profile.company_id;
  const c = (await cookies()).get(COMPANY_COOKIE)?.value;
  return c && c !== "all" ? c : null;
}

export { COMPANY_COOKIE };
