import "server-only";

import { activeCompanyId, requireAdmin, type SessionUser } from "@/lib/auth";
import { Empty, PageHeader } from "@/components/crm/chips";

/**
 * Every settings page: admins only, about one company. A company admin is
 * fixed to their own; the group admin works on the company picked in the
 * sidebar (null when "All companies" is selected).
 */
export async function settingsScope(): Promise<{ s: SessionUser; companyId: string | null }> {
  const s = await requireAdmin();
  const companyId = s.profile.role === "group_admin" ? await activeCompanyId(s) : s.profile.company_id;
  // The group admin's pick comes from a cookie; only trust it if it is a uuid.
  const valid = companyId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(companyId);
  return { s, companyId: valid ? companyId : null };
}

export function PickCompany({ title, description }: { title: string; description?: string }) {
  return (
    <>
      <PageHeader title={title} description={description} />
      <Empty title="Pick a company in the sidebar">
        Settings are kept per company. Choose Galaxy Toyota, Hans Hyundai or Autocar Repair in the company picker.
      </Empty>
    </>
  );
}
