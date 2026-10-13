/**
 * Roles: labels, what each may manage, and which screens they see.
 *
 * No server imports, so client components (the sidebar, the login form) can
 * use it. The database is the real gate -- lead_scope() and can_admin_company()
 * in the schema -- and these mirror it so the UI doesn't offer what the
 * database will refuse.
 */
import type { AppRole } from "@/lib/types/crm";

export const ROLE_LABELS: Record<AppRole, string> = {
  group_admin: "Group Admin (TSG)",
  company_admin: "Company Admin",
  sales_manager: "Sales Manager",
  team_lead: "Team Lead",
  sales_consultant: "Sales Consultant",
  telecaller: "Telecaller / CRE",
  service_advisor: "Service Advisor",
  technician: "Technician",
  insurance_executive: "Insurance Executive",
  finance_executive: "Finance Executive",
  evaluator: "Used Car Evaluator",
  accounts: "Accounts",
  marketing: "Marketing",
  viewer: "Viewer",
};

export const ALL_ROLES = Object.keys(ROLE_LABELS) as AppRole[];

/** Can change the company's setup: staff, pipelines, rules, integrations. */
export function isAdminRole(role: AppRole): boolean {
  return role === "group_admin" || role === "company_admin";
}

/** Sees beyond their own leads (mirrors lead_scope() <> 'own'). */
export function seesTeamOrMore(role: AppRole): boolean {
  return [
    "group_admin",
    "company_admin",
    "sales_manager",
    "team_lead",
    "marketing",
    "viewer",
    "accounts",
  ].includes(role);
}

/** Works leads day to day (gets a "My leads" view, tasks, handoffs). */
export function worksLeads(role: AppRole): boolean {
  return !["viewer", "accounts", "marketing"].includes(role);
}

/** Roles a company admin may hand out. Only a group admin makes group admins. */
export function assignableRoles(by: AppRole): AppRole[] {
  if (by === "group_admin") return ALL_ROLES;
  if (by === "company_admin") return ALL_ROLES.filter((r) => r !== "group_admin");
  return [];
}
