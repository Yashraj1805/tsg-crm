import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { ChevronDown, Plus, Search, SlidersHorizontal } from "lucide-react";
import { activeCompanyId, requireUser } from "@/lib/auth";
import { getCompanyConfig, indexConfig } from "@/lib/crm-data";
import { fetchLeadPage, fetchDistinctCampaigns, type LeadFilters } from "@/lib/leads-query";
import { seesTeamOrMore } from "@/lib/roles";
import { Button } from "@/components/ui/button";
import { Empty, PageHeader } from "@/components/crm/chips";
import { LeadTable } from "@/components/crm/lead-table";

export const metadata: Metadata = { title: "Leads" };

const sel = "h-10 w-full min-w-0 rounded-lg border border-input bg-white px-3 text-sm text-foreground";

export default async function LeadsPage({ searchParams }: { searchParams: Promise<LeadFilters> }) {
  const s = await requireUser();
  const f = await searchParams;
  const activeCompany = await activeCompanyId(s);
  const visibleConfig = await getCompanyConfig(activeCompany);
  const filterCompany = !activeCompany && visibleConfig.companies.find((company) => company.id === f.company);
  const companyId = activeCompany || (filterCompany ? filterCompany.id : null);
  const cfg = filterCompany ? {
    ...visibleConfig,
    pipelines: visibleConfig.pipelines.filter((pipeline) => pipeline.company_id === companyId),
    sources: visibleConfig.sources.filter((source) => source.company_id === companyId),
    staff: visibleConfig.staff.filter((person) => person.company_id === companyId),
  } : visibleConfig;
  const ix = indexConfig(cfg);
  const { rows, next, error } = await fetchLeadPage(companyId, s.id, f, visibleConfig.companies.map((company) => company.id));

  const pipeline = f.pipeline ? ix.pipeline.get(f.pipeline) : undefined;
  const nextHref = next ? `/crm/leads?${new URLSearchParams({ ...stripEmpty(f), cursor: next })}` : null;

  return (
    <>
      <PageHeader title="Leads" description="Find leads, see who owns them and track the next follow-up.">
        <Button asChild>
          <Link href="/crm/leads/new">
            <Plus /> New lead
          </Link>
        </Button>
      </PageHeader>

      {/* A plain GET form: filters live in the URL, so a filtered view can be bookmarked and shared. */}
      <form className="mb-4 rounded-xl border bg-white" method="get">
        <div className="grid items-end gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_9rem_auto]">
          <label className="min-w-0 space-y-1.5 text-sm font-medium">
            <span>Search leads</span>
            <span className="relative block">
              <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden />
              <input name="q" defaultValue={f.q ?? ""} placeholder="Phone number or lead number" className={`${sel} pl-9`} />
            </span>
          </label>
          <div className="min-w-0 space-y-1.5 text-sm font-medium">
            <label htmlFor="lead-filter-status">Status</label>
            <select id="lead-filter-status" name="status" defaultValue={f.status ?? "open"} className={sel}>
              <option value="open">Open</option>
              <option value="won">Won</option>
              <option value="lost">Lost</option>
              <option value="junk">Junk</option>
              <option value="all">All statuses</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <Button type="submit">Apply filters</Button>
            <Button asChild variant="ghost"><Link href="/crm/leads">Reset</Link></Button>
          </div>
        </div>
        <details className="group border-t" open={Boolean(filterCompany || f.pipeline || f.stage || f.temp || f.handler || f.owner || f.source || f.campaign || f.sort) || undefined}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold text-primary [&::-webkit-details-marker]:hidden">
            <SlidersHorizontal className="size-4" aria-hidden /> More filters
            <ChevronDown className="ml-auto size-4 group-open:rotate-180" aria-hidden />
          </summary>
          <div className="grid gap-3 px-4 pb-4 sm:grid-cols-2 xl:grid-cols-4">
            {!activeCompany && visibleConfig.companies.length > 1 && (
              <div className="min-w-0 space-y-1 text-sm font-medium">
                <label htmlFor="lead-filter-company">Company</label>
                <select id="lead-filter-company" name="company" defaultValue={filterCompany ? filterCompany.id : ""} className={sel}>
                  <option value="">All companies</option>
                  {visibleConfig.companies.map((company) => (
                    <option key={company.id} value={company.id}>{company.name}</option>
                  ))}
                </select>
              </div>
            )}
            <div className="min-w-0 space-y-1 text-sm font-medium">
              <label htmlFor="lead-filter-pipeline">Pipeline</label>
              <select id="lead-filter-pipeline" name="pipeline" defaultValue={f.pipeline ?? ""} className={sel}>
                <option value="">All pipelines</option>
                {cfg.pipelines.map((p) => (
                  <option key={p.id} value={p.id}>
                    {companyId ? "" : `${ix.company.get(p.company_id)?.code} · `}
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            {pipeline && (
              <div className="min-w-0 space-y-1 text-sm font-medium">
                <label htmlFor="lead-filter-stage">Stage</label>
                <select id="lead-filter-stage" name="stage" defaultValue={f.stage ?? ""} className={sel}>
                  <option value="">All stages</option>
                  {pipeline.stages.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="min-w-0 space-y-1 text-sm font-medium">
              <label htmlFor="lead-filter-temp">Temperature</label>
              <select id="lead-filter-temp" name="temp" defaultValue={f.temp ?? ""} className={sel}>
                <option value="">Any temperature</option>
                <option value="hot">Hot</option>
                <option value="warm">Warm</option>
                <option value="cold">Cold</option>
              </select>
            </div>
            <div className="min-w-0 space-y-1 text-sm font-medium">
              <label htmlFor="lead-filter-handler">Handled by</label>
              <select id="lead-filter-handler" name="handler" defaultValue={f.handler ?? ""} className={sel}>
                <option value="">AI or person</option>
                <option value="ai">With AI</option>
                <option value="human">With a person</option>
              </select>
            </div>
            <div className="min-w-0 space-y-1 text-sm font-medium">
              <label htmlFor="lead-filter-owner">Owner</label>
              <select id="lead-filter-owner" name="owner" defaultValue={f.owner ?? ""} className={sel}>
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
            </div>
            <div className="min-w-0 space-y-1 text-sm font-medium">
              <label htmlFor="lead-filter-source">Source</label>
              <select id="lead-filter-source" name="source" defaultValue={f.source ?? ""} className={sel}>
                <option value="">All sources</option>
                {cfg.sources.map((src) => (
                  <option key={src.id} value={src.id}>
                    {companyId ? "" : `${ix.company.get(src.company_id)?.code} · `}
                    {src.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0 space-y-1 text-sm font-medium">
              <label htmlFor="lead-filter-campaign">Campaign</label>
              <Suspense fallback={<CampaignSelect selected={f.campaign} options={[]} />}>
                {error ? <CampaignSelect selected={f.campaign} options={[]} /> : <CampaignOptions companyId={companyId} selected={f.campaign} />}
              </Suspense>
            </div>
            <div className="min-w-0 space-y-1 text-sm font-medium">
              <label htmlFor="lead-filter-sort">Sort by</label>
              <select id="lead-filter-sort" name="sort" defaultValue={f.sort ?? ""} className={sel}>
                <option value="">Newest first</option>
                <option value="score">Hottest first (top 50)</option>
                <option value="stuck">Stuck longest (top 50)</option>
              </select>
            </div>
          </div>
        </details>
      </form>

      {error ? (
        <Empty title={error === "timeout" ? "Leads took too long to load" : "Could not load leads"}>
          <p>{error === "timeout" ? "Try one company or search for a specific lead." : "Try loading the same filters again."}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button asChild size="sm" variant="outline"><a href={`/crm/leads?${new URLSearchParams(stripEmpty(f))}`}>Try again</a></Button>
            {!activeCompany && !filterCompany && visibleConfig.companies.map((company) => (
              <Button asChild key={company.id} size="sm" variant="outline">
                <Link href={`?${new URLSearchParams({ ...stripEmpty({ ...f, cursor: undefined }), company: company.id })}`}>{company.name}</Link>
              </Button>
            ))}
          </div>
        </Empty>
      ) : rows.length === 0 ? (
        <Empty title="No leads match">Try another filter, or check the spelling of the lead number.</Empty>
      ) : (
        <LeadTable rows={rows} ix={ix} showCompany={!companyId} />
      )}

      <div className="mt-4 flex justify-between text-sm">
        {f.cursor ? (
          <a href={`/crm/leads?${new URLSearchParams(stripEmpty({ ...f, cursor: undefined }))}`} className="text-primary hover:underline">
            ← Back to newest
          </a>
        ) : (
          <span />
        )}
        {nextHref && (
          <a href={nextHref} className="text-primary hover:underline">
            Older leads →
          </a>
        )}
      </div>
    </>
  );
}

async function CampaignOptions({ companyId, selected }: { companyId: string | null; selected?: string }) {
  return <CampaignSelect selected={selected} options={await fetchDistinctCampaigns(companyId)} />;
}

function CampaignSelect({ selected, options }: { selected?: string; options: string[] }) {
  const values = selected && !options.includes(selected) ? [selected, ...options] : options;
  return (
    <select id="lead-filter-campaign" name="campaign" defaultValue={selected ?? ""} className={sel}>
      <option value="">All campaigns</option>
      {values.map((campaign) => <option key={campaign} value={campaign}>{campaign}</option>)}
    </select>
  );
}

function stripEmpty(f: LeadFilters): Record<string, string> {
  return Object.fromEntries(Object.entries(f).filter(([, v]) => typeof v === "string" && v !== "")) as Record<
    string,
    string
  >;
}
