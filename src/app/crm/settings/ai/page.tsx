import { createClient } from "@/lib/supabase/server";
import { getCompanyConfig } from "@/lib/crm-data";
import type { DispositionRule } from "@/lib/types/crm";
import { PageHeader } from "@/components/crm/chips";
import { AiAgentsManager } from "@/components/settings/ai-agents-manager";
import { DispositionRulesManager } from "@/components/settings/disposition-rules-manager";
import { PickCompany, settingsScope } from "../_shared";

export default async function AiSettingsPage() {
  const { s, companyId } = await settingsScope();
  const title = "AI & calling";
  if (!companyId) return <PickCompany title={title} description="AI agents and what each call outcome does." />;

  const supabase = await createClient();
  const [cfg, rulesRes] = await Promise.all([
    getCompanyConfig(companyId),
    supabase
      .from("disposition_rules")
      .select("*")
      .or(`company_id.is.null,company_id.eq.${companyId}`)
      .order("code"),
  ]);
  const rules = (rulesRes.data ?? []) as DispositionRule[];
  const isGroup = s.profile.role === "group_admin";
  const company = cfg.companies.find((c) => c.id === companyId);
  // Stage names across this company's pipelines, as hints for target stages.
  const stageNames = [...new Set(cfg.pipelines.flatMap((p) => p.stages.map((st) => st.name)))].sort((a, b) =>
    a.localeCompare(b)
  );

  return (
    <>
      <PageHeader
        title={title}
        description={`AI agents and what each call or chat outcome does to a lead, for ${company?.name ?? "this company"}.`}
      />
      <div className="space-y-6">
        <AiAgentsManager
          agents={cfg.aiAgents.filter((a) => a.company_id === null || a.company_id === companyId)}
          isGroupAdmin={isGroup}
        />
        <DispositionRulesManager
          groupRules={rules.filter((r) => r.company_id === null)}
          companyRules={rules.filter((r) => r.company_id === companyId)}
          pipelines={cfg.pipelines.map((p) => ({ value: p.id, label: p.name }))}
          stageNames={stageNames}
          isGroupAdmin={isGroup}
        />
      </div>
    </>
  );
}
