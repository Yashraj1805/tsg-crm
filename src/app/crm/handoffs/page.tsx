import type { Metadata } from "next";
import { activeCompanyId, requireUser } from "@/lib/auth";
import { getCompanyConfig, indexConfig } from "@/lib/crm-data";
import type { LeadRow } from "@/lib/leads-query";
import { seesTeamOrMore } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { Empty, PageHeader } from "@/components/crm/chips";
import { LeadTable } from "@/components/crm/lead-table";

export const metadata: Metadata = { title: "Needs a person" };

/**
 * The human work queue: leads the AI (or a rule) handed over, oldest
 * handoff first. Served by the partial index leads_handoff_idx.
 */
export default async function HandoffsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const s = await requireUser();
  const { view } = await searchParams;
  const companyId = await activeCompanyId(s);
  const cfg = await getCompanyConfig(companyId);
  const ix = indexConfig(cfg);
  const wide = seesTeamOrMore(s.profile.role);
  const mineOnly = !wide || view !== "all";

  const supabase = await createClient();
  let q = supabase
    .from("leads")
    .select("*, customer:customers(full_name, phone)")
    .eq("needs_human", true)
    .eq("stage_category", "open");
  if (companyId) q = q.eq("company_id", companyId);
  if (mineOnly) q = q.eq("owner_id", s.id);
  const { data } = await q.order("handoff_at", { ascending: true }).limit(200);
  const rows = (data ?? []) as unknown as LeadRow[];

  return (
    <>
      <PageHeader
        title="Needs a person"
        description="Leads the AI handed over: test drives, hot buyers, complaints, customers who asked for a person. Oldest first."
      >
        {wide && (
          <div className="flex rounded-lg border bg-white p-0.5 text-sm">
            <a href="?view=mine" className={`rounded-md px-3 py-1 ${mineOnly ? "bg-primary text-white" : "text-slate-600"}`}>
              Mine
            </a>
            <a href="?view=all" className={`rounded-md px-3 py-1 ${!mineOnly ? "bg-primary text-white" : "text-slate-600"}`}>
              Everyone I can see
            </a>
          </div>
        )}
      </PageHeader>
      {rows.length === 0 ? (
        <Empty title="Nothing waiting">The AI is handling everything else. New handoffs appear here and in your notifications.</Empty>
      ) : (
        <LeadTable rows={rows} ix={ix} showCompany={!companyId} showHandoffReason />
      )}
    </>
  );
}
