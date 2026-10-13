import { getCompanyConfig } from "@/lib/crm-data";
import { PageHeader } from "@/components/crm/chips";
import { SourcesManager } from "@/components/settings/sources-manager";
import { PickCompany, settingsScope } from "../_shared";

export default async function SourcesSettingsPage() {
  const { companyId } = await settingsScope();
  const title = "Lead sources";
  if (!companyId) return <PickCompany title={title} description="Where leads come from." />;

  const cfg = await getCompanyConfig(companyId);
  const company = cfg.companies.find((c) => c.id === companyId);
  return (
    <>
      <PageHeader
        title={title}
        description={`Where ${company?.name ?? "this company"}'s leads come from. Integrations and imports refer to a source by its code.`}
      />
      <SourcesManager sources={cfg.sources} />
    </>
  );
}
