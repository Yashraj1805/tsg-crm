import Link from "next/link";
import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { activeCompanyId, requireUser } from "@/lib/auth";
import { getCompanyConfig, indexConfig } from "@/lib/crm-data";
import { fetchLeadPage, fetchDistinctCampaigns, type LeadFilters } from "@/lib/leads-query";
import { seesTeamOrMore } from "@/lib/roles";
import { Button } from "@/components/ui/button";
import { Empty, PageHeader } from "@/components/crm/chips";
import { LeadTable } from "@/components/crm/lead-table";

export const metadata: Metadata = { title: "Leads" };

const sel = "rounded-lg border bg-white px-2 py-1.5 text-sm";

export default async function LeadsPage({ searchParams }: { searchParams: Promise<LeadFilters> }) {
  const s = await requireUser();
  const f = await searchParams;
  const companyId = await activeCompanyId(s);
  const cfg = await getCompanyConfig(companyId);
  const ix = indexConfig(cfg);
  const { rows, next } = await fetchLeadPage(companyId, s.id, f);
  const campaigns = await fetchDistinctCampaigns(companyId);

  const pipeline = f.pipeline ? ix.pipeline.get(f.pipeline) : undefined;
  const nextHref = next ? `?${new URLSearchParams({ ...stripEmpty(f), cursor: next })}` : null;

  return (
    <>
      <PageHeader title="Leads" description="Newest first. Filter, or search by phone number or lead number.">
        <Button asChild>
          <Link href="/crm/leads/new">
            <Plus /> New lead
          </Link>
        </Button>
      </PageHeader>

      {/* A plain GET form: filters live in the URL, so a filtered view can be bookmarked and shared. */}
      <form className="mb-4 flex flex-wrap items-end gap-2 rounded-xl border bg-white p-3" method="get">
        <input
          name="q"
          defaultValue={f.q ?? ""}
          placeholder="Phone or lead no."
          className="w-44 rounded-lg border px-2 py-1.5 text-sm"
        />
        <select name="pipeline" defaultValue={f.pipeline ?? ""} className={sel}>
          <option value="">All pipelines</option>
          {cfg.pipelines.map((p) => (
            <option key={p.id} value={p.id}>
              {companyId ? "" : `${ix.company.get(p.company_id)?.code} · `}
              {p.name}
            </option>
          ))}
        </select>
        {pipeline && (
          <select name="stage" defaultValue={f.stage ?? ""} className={sel}>
            <option value="">All stages</option>
            {pipeline.stages.map((st) => (
              <option key={st.id} value={st.id}>
                {st.name}
              </option>
            ))}
          </select>
        )}
        <select name="status" defaultValue={f.status ?? "open"} className={sel}>
          <option value="open">Open</option>
          <option value="won">Won</option>
          <option value="lost">Lost</option>
          <option value="junk">Junk</option>
          <option value="all">All</option>
        </select>
        <select name="temp" defaultValue={f.temp ?? ""} className={sel}>
          <option value="">Any temperature</option>
          <option value="hot">Hot</option>
          <option value="warm">Warm</option>
          <option value="cold">Cold</option>
        </select>
        <select name="handler" defaultValue={f.handler ?? ""} className={sel}>
          <option value="">AI or person</option>
          <option value="ai">With AI</option>
          <option value="human">With a person</option>
        </select>
        <select name="owner" defaultValue={f.owner ?? ""} className={sel}>
          <option value="">Anyone</option>
          <option value="me">Mine</option>
          {seesTeamOrMore(s.profile.role) && (
            <>
              <option value="none">Unassigned</option>
              {cfg.staff
                .filter((p) => p.active)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                  </option>
                ))}
            </>
          )}
        </select>
        <select name="source" defaultValue={f.source ?? ""} className={sel}>
          <option value="">All sources</option>
          {cfg.sources.map((src) => (
            <option key={src.id} value={src.id}>
              {companyId ? "" : `${ix.company.get(src.company_id)?.code} · `}
              {src.name}
            </option>
          ))}
        </select>
        <select name="campaign" defaultValue={f.campaign ?? ""} className={sel}>
          <option value="">All campaigns</option>
          {campaigns.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select name="sort" defaultValue={f.sort ?? ""} className={sel}>
          <option value="">Newest first</option>
          <option value="score">Hottest first (top 50)</option>
          <option value="stuck">Stuck longest (top 50)</option>
        </select>
        <Button type="submit" size="sm">
          Apply
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link href="/crm/leads">Reset</Link>
        </Button>
      </form>

      {rows.length === 0 ? (
        <Empty title="No leads match">Try another filter, or check the spelling of the lead number.</Empty>
      ) : (
        <LeadTable rows={rows} ix={ix} showCompany={!companyId} />
      )}

      <div className="mt-4 flex justify-between text-sm">
        {f.cursor ? (
          <Link href={`?${new URLSearchParams(stripEmpty({ ...f, cursor: undefined }))}`} className="text-primary hover:underline">
            ← Back to newest
          </Link>
        ) : (
          <span />
        )}
        {nextHref && (
          <Link href={nextHref} className="text-primary hover:underline">
            Older leads →
          </Link>
        )}
      </div>
    </>
  );
}

function stripEmpty(f: LeadFilters): Record<string, string> {
  return Object.fromEntries(Object.entries(f).filter(([, v]) => typeof v === "string" && v !== "")) as Record<
    string,
    string
  >;
}
