import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getCompanyConfig } from "@/lib/crm-data";
import { isAdminRole } from "@/lib/roles";
import type { AppRole } from "@/lib/types/crm";
import { PageHeader } from "@/components/crm/chips";
import { ImportWizard } from "@/components/import/import-wizard";

/** Same list as importLeadsChunk in @/lib/actions/import-actions. */
const IMPORT_ROLES: AppRole[] = ["sales_manager", "marketing", "team_lead"];

export default async function ImportPage() {
  const s = await requireUser();
  const role = s.profile.role;
  if (!isAdminRole(role) && !IMPORT_ROLES.includes(role)) redirect("/crm");

  const isGroupAdmin = role === "group_admin";
  const cfg = await getCompanyConfig(isGroupAdmin ? null : s.profile.company_id);

  const companies = isGroupAdmin
    ? cfg.companies.filter((c) => c.active)
    : s.company
      ? [s.company]
      : [];

  return (
    <div>
      <PageHeader
        title="Import leads"
        description="Upload an Excel or CSV export. Each row becomes a lead, or merges into the customer's open lead in that pipeline."
      />
      <ImportWizard
        companies={companies.map((c) => ({ id: c.id, code: c.code, name: c.name }))}
        pipelines={cfg.pipelines
          .filter((p) => p.active)
          .map((p) => ({ id: p.id, company_id: p.company_id, name: p.name }))}
        sources={cfg.sources
          .filter((x) => x.active)
          .map((x) => ({ id: x.id, company_id: x.company_id, name: x.name }))}
        fixedCompany={!isGroupAdmin}
      />
    </div>
  );
}
