import { createClient } from "@/lib/supabase/server";
import { getCompanyConfig } from "@/lib/crm-data";
import type { AutomationRule } from "@/lib/types/crm";
import { PageHeader } from "@/components/crm/chips";
import { AutomationManager } from "@/components/settings/automation-manager";
import { PickCompany, settingsScope } from "../_shared";

export default async function AutomationSettingsPage() {
  const { companyId } = await settingsScope();
  const title = "Automation";
  if (!companyId) return <PickCompany title={title} description='"When X happens, do Y" rules.' />;

  const supabase = await createClient();
  const [cfg, rulesRes, poolsRes] = await Promise.all([
    getCompanyConfig(companyId),
    supabase
      .from("automation_rules")
      .select("*")
      .eq("company_id", companyId)
      .order("sort")
      .order("created_at"),
    supabase.from("assignment_pools").select("id, name, active").eq("company_id", companyId).order("name"),
  ]);

  const stageNames = [...new Set(cfg.pipelines.flatMap((p) => p.stages.map((s) => s.name)))].sort((a, b) =>
    a.localeCompare(b)
  );
  const company = cfg.companies.find((c) => c.id === companyId);

  return (
    <>
      <PageHeader
        title={title}
        description={`"When X happens, do Y" rules for ${company?.name ?? "this company"}. Rules run in sort order; every condition you set must match.`}
      />
      <AutomationManager
        rules={(rulesRes.data ?? []) as AutomationRule[]}
        options={{
          pools: ((poolsRes.data ?? []) as { id: string; name: string; active: boolean }[]).map((p) => ({
            value: p.id,
            label: p.active ? p.name : `${p.name} (inactive)`,
          })),
          agents: cfg.aiAgents
            .filter((a) => a.company_id === null || a.company_id === companyId)
            .map((a) => ({ value: a.id, label: a.active ? a.name : `${a.name} (inactive)` })),
          sources: cfg.sources.map((s) => ({ value: s.code, label: s.name })),
          stageNames: stageNames.map((n) => ({ value: n, label: n })),
          branches: cfg.branches.map((b) => ({ value: b.id, label: b.name })),
          models: cfg.models.map((m) => ({ value: m.id, label: `${m.make} ${m.model}` })),
        }}
      />
    </>
  );
}
