import type { Metadata } from "next";
import { activeCompanyId, requireUser } from "@/lib/auth";
import { getCompanyConfig } from "@/lib/crm-data";
import { PageHeader } from "@/components/crm/chips";
import { NewLeadForm } from "@/components/lead/new-lead-form";

export const metadata: Metadata = { title: "New lead" };

export default async function NewLeadPage() {
  const s = await requireUser();
  const companyId = await activeCompanyId(s);
  const cfg = await getCompanyConfig(companyId);

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="New lead"
        description="Walk-in, phone call or referral. If this customer already has an open lead in the pipeline, the enquiry is added to it instead of creating a duplicate."
      />
      <NewLeadForm
        fixedCompanyId={s.profile.role === "group_admin" ? companyId : s.profile.company_id}
        companies={cfg.companies.map((c) => ({ id: c.id, label: c.name }))}
        pipelines={cfg.pipelines.filter((p) => p.active).map((p) => ({ id: p.id, company_id: p.company_id, label: p.name, hasAi: !!p.default_ai_agent_id }))}
        sources={cfg.sources.filter((x) => x.active).map((x) => ({ id: x.id, company_id: x.company_id, label: x.name }))}
        branches={cfg.branches.filter((b) => b.active).map((b) => ({ id: b.id, company_id: b.company_id, label: b.name }))}
        models={cfg.models.map((m) => ({ id: m.id, company_id: m.company_id, label: `${m.make} ${m.model}` }))}
      />
    </div>
  );
}
