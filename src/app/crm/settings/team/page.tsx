import { createClient } from "@/lib/supabase/server";
import { getCompanyConfig } from "@/lib/crm-data";
import { assignableRoles } from "@/lib/roles";
import type { Profile } from "@/lib/types/crm";
import { PageHeader } from "@/components/crm/chips";
import { StaffManager } from "@/components/settings/staff-manager";
import { PoolsManager, type PoolRow } from "@/components/settings/pools-manager";
import { PickCompany, settingsScope } from "../_shared";

export default async function TeamSettingsPage() {
  const { s, companyId } = await settingsScope();
  const title = "Team & pools";
  if (!companyId) return <PickCompany title={title} description="Staff accounts and round-robin assignment." />;

  const supabase = await createClient();
  const isGroup = s.profile.role === "group_admin";
  const [cfg, staffRes, groupRes, poolsRes] = await Promise.all([
    getCompanyConfig(companyId),
    supabase.from("profiles").select("*").eq("company_id", companyId).order("full_name"),
    isGroup
      ? supabase.from("profiles").select("*").eq("role", "group_admin").order("full_name")
      : Promise.resolve({ data: [] }),
    supabase
      .from("assignment_pools")
      .select("id, name, pipeline_id, branch_id, active, members:pool_members(profile_id, active, last_assigned_at)")
      .eq("company_id", companyId)
      .order("name"),
  ]);

  const staff = (staffRes.data ?? []) as Profile[];
  const groupAdmins = (groupRes.data ?? []) as Profile[];
  const company = cfg.companies.find((c) => c.id === companyId);

  return (
    <>
      <PageHeader
        title={title}
        description={`Staff accounts and round-robin assignment for ${company?.name ?? "this company"}.`}
      />
      <div className="space-y-6">
        <StaffManager
          staff={staff}
          groupAdmins={groupAdmins}
          branches={cfg.branches.map((b) => ({ id: b.id, name: b.name }))}
          roles={assignableRoles(s.profile.role)}
          meId={s.id}
          isGroupAdmin={isGroup}
        />
        <PoolsManager
          pools={(poolsRes.data ?? []) as PoolRow[]}
          pipelines={cfg.pipelines.map((p) => ({ id: p.id, name: p.name }))}
          branches={cfg.branches.map((b) => ({ id: b.id, name: b.name }))}
          staff={staff.map((p) => ({ id: p.id, full_name: p.full_name, active: p.active }))}
        />
      </div>
    </>
  );
}
