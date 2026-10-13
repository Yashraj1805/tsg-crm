"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { activeCompanyId, requireAdmin, type SessionUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ALL_ROLES, assignableRoles } from "@/lib/roles";
import type { ActionResult, AppRole, Profile } from "@/lib/types/crm";

/**
 * Staff accounts and round-robin pools.
 *
 * profiles has no write policy (nobody may promote themselves from the
 * browser), so staff writes use the service-role client -- which bypasses
 * RLS. Every check the database would otherwise make is therefore made here,
 * before the admin client is touched:
 *   - the caller is an admin (requireAdmin);
 *   - a company admin only touches profiles of their own company; the group
 *     admin works on the company picked in the sidebar (or on group admins);
 *   - only the group admin hands out group_admin (assignableRoles);
 *   - nobody changes their own role or deactivates themselves;
 *   - branch and manager belong to the same company as the person.
 *
 * Pools are company config with admin RLS policies, so they use the
 * caller's own client.
 */

const uuid = z.string().uuid();
const optionalUuid = z
  .string()
  .uuid()
  .nullable()
  .optional()
  .or(z.literal(""))
  .transform((v) => (v ? v : null));
const roleSchema = z.enum(ALL_ROLES as [AppRole, ...AppRole[]]);

function invalid(e: z.ZodError): ActionResult<never> {
  return { ok: false, error: e.issues[0]?.message ?? "Check the form." };
}

function done<T>(data?: T): ActionResult<T> {
  revalidatePath("/crm/settings/team");
  revalidatePath("/crm", "layout");
  return { ok: true, data };
}

/** The company an admin is working on: their own, or the group admin's pick. */
async function workingCompany(s: SessionUser): Promise<string | null> {
  return s.profile.role === "group_admin" ? activeCompanyId(s) : s.profile.company_id;
}

type Admin = ReturnType<typeof createAdminClient>;

/** Branch and manager must belong to `companyId`. Null company = neither allowed. */
async function checkBranchAndManager(
  admin: Admin,
  companyId: string | null,
  branchId: string | null,
  managerId: string | null,
  selfId?: string
): Promise<string | null> {
  if (!companyId) {
    if (branchId || managerId) return "A group admin has no branch or manager.";
    return null;
  }
  if (branchId) {
    const { data } = await admin.from("branches").select("company_id").eq("id", branchId).maybeSingle();
    if (!data || data.company_id !== companyId) return "That branch belongs to a different company.";
  }
  if (managerId) {
    if (managerId === selfId) return "Someone cannot be their own manager.";
    const { data } = await admin.from("profiles").select("company_id, active").eq("id", managerId).maybeSingle();
    if (!data || data.company_id !== companyId) return "That manager belongs to a different company.";
    if (!data.active) return "That manager is not active.";
  }
  return null;
}

/**
 * Loads a staff profile the caller may manage, or an error. A company admin
 * may manage their own company only; the group admin the active company and
 * other group admins.
 */
async function manageableProfile(
  s: SessionUser,
  admin: Admin,
  id: string
): Promise<{ profile: Profile } | { error: string }> {
  const { data } = await admin.from("profiles").select("*").eq("id", id).maybeSingle();
  const target = data as Profile | null;
  if (!target) return { error: "Staff member not found." };
  if (s.profile.role === "company_admin") {
    if (!s.profile.company_id || target.company_id !== s.profile.company_id) {
      return { error: "You can only manage staff of your own company." };
    }
    return { profile: target };
  }
  // group_admin
  if (target.role === "group_admin" || target.id === s.id) return { profile: target };
  const company = await activeCompanyId(s);
  if (!company) return { error: "Pick a company in the sidebar." };
  if (target.company_id !== company) return { error: "This person belongs to another company." };
  return { profile: target };
}

// ---------------------------------------------------------------------
// Create staff
// ---------------------------------------------------------------------
const createStaffSchema = z.object({
  full_name: z.string().trim().min(2, "Enter the full name").max(120),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{3,40}$/, "Username: 3-40 characters, letters, digits, dot, dash or underscore"),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(200),
  phone: z.string().trim().max(20).optional().or(z.literal("")),
  role: roleSchema,
  branch_id: optionalUuid,
  manager_id: optionalUuid,
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
});

export type CreateStaffInput = z.input<typeof createStaffSchema>;

export async function createStaff(input: CreateStaffInput): Promise<ActionResult<{ id: string }>> {
  const s = await requireAdmin();
  const parsed = createStaffSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const p = parsed.data;

  if (!assignableRoles(s.profile.role).includes(p.role)) {
    return { ok: false, error: "You cannot give that role." };
  }

  let companyId: string | null = null;
  if (p.role !== "group_admin") {
    companyId = await workingCompany(s);
    if (!companyId) return { ok: false, error: "Pick a company in the sidebar." };
  }

  try {
    const admin = createAdminClient();
    const bad = await checkBranchAndManager(admin, companyId, p.branch_id, p.manager_id);
    if (bad) return { ok: false, error: bad };

    const { data: taken } = await admin
      .from("profiles")
      .select("id")
      .ilike("username", p.username.replace(/[%_\\]/g, "\\$&"))
      .maybeSingle();
    if (taken) return { ok: false, error: "That username is taken." };

    const { data: created, error: authError } = await admin.auth.admin.createUser({
      email: p.email,
      password: p.password,
      email_confirm: true,
      user_metadata: { full_name: p.full_name },
    });
    if (authError || !created.user) {
      return { ok: false, error: authError?.message ?? "Could not create the login." };
    }

    const { error: profileError } = await admin.from("profiles").insert({
      id: created.user.id,
      username: p.username,
      full_name: p.full_name,
      email: p.email,
      phone: p.phone || null,
      role: p.role,
      company_id: companyId,
      branch_id: p.branch_id,
      manager_id: p.manager_id,
      active: true,
    });
    if (profileError) {
      // Don't leave a login without a profile behind.
      await admin.auth.admin.deleteUser(created.user.id);
      return {
        ok: false,
        error: profileError.code === "23505" ? "That username is taken." : profileError.message,
      };
    }
    return done({ id: created.user.id });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not create the staff member." };
  }
}

// ---------------------------------------------------------------------
// Edit staff
// ---------------------------------------------------------------------
const updateStaffSchema = z.object({
  id: uuid,
  role: roleSchema,
  branch_id: optionalUuid,
  manager_id: optionalUuid,
  active: z.boolean(),
});

export type UpdateStaffInput = z.input<typeof updateStaffSchema>;

export async function updateStaff(input: UpdateStaffInput): Promise<ActionResult> {
  const s = await requireAdmin();
  const parsed = updateStaffSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const p = parsed.data;

  try {
    const admin = createAdminClient();
    const found = await manageableProfile(s, admin, p.id);
    if ("error" in found) return { ok: false, error: found.error };
    const target = found.profile;

    if (target.id === s.id) {
      if (p.role !== target.role) return { ok: false, error: "You cannot change your own role." };
      if (!p.active) return { ok: false, error: "You cannot deactivate yourself." };
    }
    if (p.role !== target.role && !assignableRoles(s.profile.role).includes(p.role)) {
      return { ok: false, error: "You cannot give that role." };
    }
    // A company admin may not touch a group admin (already excluded by
    // manageableProfile, since a group admin has no company), and only a
    // group admin may move someone in or out of group_admin.
    if ((target.role === "group_admin" || p.role === "group_admin") && s.profile.role !== "group_admin") {
      return { ok: false, error: "Only the group admin can manage group admins." };
    }

    let companyId: string | null;
    if (p.role === "group_admin") {
      companyId = null;
    } else {
      companyId = target.company_id ?? (await workingCompany(s));
      if (!companyId) return { ok: false, error: "Pick a company in the sidebar." };
    }

    const bad = await checkBranchAndManager(admin, companyId, p.branch_id, p.manager_id, target.id);
    if (bad) return { ok: false, error: bad };

    const { error } = await admin
      .from("profiles")
      .update({
        role: p.role,
        company_id: companyId,
        branch_id: p.branch_id,
        manager_id: p.manager_id,
        active: p.active,
      })
      .eq("id", target.id);
    if (error) return { ok: false, error: error.message };

    // RLS already shuts an inactive profile out of every row; banning the
    // login as well stops new sign-ins and token refreshes, so someone who
    // has left can't keep a session alive.
    if (p.active !== target.active) {
      const ban = await admin.auth.admin.updateUserById(target.id, {
        ban_duration: p.active ? "none" : "876000h",
      });
      if (ban.error) return { ok: false, error: `Saved, but the login could not be ${p.active ? "restored" : "blocked"}: ${ban.error.message}` };
    }
    return done();
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not update the staff member." };
  }
}

const resetSchema = z.object({
  id: uuid,
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
});

export async function resetStaffPassword(input: z.input<typeof resetSchema>): Promise<ActionResult> {
  const s = await requireAdmin();
  const parsed = resetSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  try {
    const admin = createAdminClient();
    const found = await manageableProfile(s, admin, parsed.data.id);
    if ("error" in found) return { ok: false, error: found.error };
    if (found.profile.role === "group_admin" && s.profile.role !== "group_admin") {
      return { ok: false, error: "Only the group admin can manage group admins." };
    }
    const { error } = await admin.auth.admin.updateUserById(found.profile.id, {
      password: parsed.data.password,
    });
    if (error) return { ok: false, error: error.message };
    return done();
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not reset the password." };
  }
}

// ---------------------------------------------------------------------
// Round-robin pools (caller's own client; RLS admin policies apply)
// ---------------------------------------------------------------------
const poolSchema = z.object({
  name: z.string().trim().min(2, "Give the pool a name").max(80),
  pipeline_id: optionalUuid,
  branch_id: optionalUuid,
});

export async function createPool(input: z.input<typeof poolSchema>): Promise<ActionResult> {
  const s = await requireAdmin();
  const parsed = poolSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const p = parsed.data;
  const companyId = await workingCompany(s);
  if (!companyId) return { ok: false, error: "Pick a company in the sidebar." };

  const supabase = await createClient();
  if (p.pipeline_id) {
    const { data } = await supabase.from("pipelines").select("company_id").eq("id", p.pipeline_id).maybeSingle();
    if (!data || data.company_id !== companyId) return { ok: false, error: "Pick a pipeline of this company." };
  }
  if (p.branch_id) {
    const { data } = await supabase.from("branches").select("company_id").eq("id", p.branch_id).maybeSingle();
    if (!data || data.company_id !== companyId) return { ok: false, error: "Pick a branch of this company." };
  }
  const { error } = await supabase.from("assignment_pools").insert({
    company_id: companyId,
    name: p.name,
    pipeline_id: p.pipeline_id,
    branch_id: p.branch_id,
  });
  if (error) {
    return { ok: false, error: error.code === "23505" ? "A pool with that name exists." : error.message };
  }
  return done();
}

export async function setPoolActive(input: { id: string; active: boolean }): Promise<ActionResult> {
  await requireAdmin();
  const parsed = z.object({ id: uuid, active: z.boolean() }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("assignment_pools")
    .update({ active: parsed.data.active }, { count: "exact" })
    .eq("id", parsed.data.id);
  if (error) return { ok: false, error: error.message };
  if (!count) return { ok: false, error: "Pool not found." };
  return done();
}

const memberSchema = z.object({ pool_id: uuid, profile_id: uuid });

export async function addPoolMember(input: z.input<typeof memberSchema>): Promise<ActionResult> {
  await requireAdmin();
  const parsed = memberSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const supabase = await createClient();
  const { data: pool } = await supabase
    .from("assignment_pools")
    .select("company_id")
    .eq("id", parsed.data.pool_id)
    .maybeSingle();
  if (!pool) return { ok: false, error: "Pool not found." };
  const { data: person } = await supabase
    .from("profiles")
    .select("company_id, active")
    .eq("id", parsed.data.profile_id)
    .maybeSingle();
  if (!person || person.company_id !== pool.company_id || !person.active) {
    return { ok: false, error: "Pick an active staff member of this company." };
  }
  const { error } = await supabase
    .from("pool_members")
    .upsert({ pool_id: parsed.data.pool_id, profile_id: parsed.data.profile_id, active: true });
  if (error) return { ok: false, error: error.message };
  return done();
}

export async function removePoolMember(input: z.input<typeof memberSchema>): Promise<ActionResult> {
  await requireAdmin();
  const parsed = memberSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("pool_members")
    .delete({ count: "exact" })
    .eq("pool_id", parsed.data.pool_id)
    .eq("profile_id", parsed.data.profile_id);
  if (error) return { ok: false, error: error.message };
  if (!count) return { ok: false, error: "Member not found." };
  return done();
}
