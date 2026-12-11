import { Empty } from "@/components/crm/chips";
import { OpenSalesDemo, SalesDemo } from "@/components/crm/sales-demo";
import { requireUser } from "@/lib/auth";
import { dealViewHref, readDealFilters, type DealLayout, type DemoDealRow, type DemoSavedView } from "@/lib/demo-deal-views";
import { demoEnquiryColumns, demoStageOptions, type DemoAccount, type DemoContact, type DemoDeal, type DemoEnquiry, type DemoPipeline, type DemoPipelineStage } from "@/lib/demo-sales";
import { createClient } from "@/lib/supabase/server";
import { formatDateKeyIST } from "@/lib/utils";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const dealColumns = "id,title,account_id,contact_id,stage,amount,currency,expected_close,owner_key,pipeline_id,pipeline_stage_id,lost_reason";

export default async function SalesDemoPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const supabase = await createClient();
  const { data: workspace, error } = await supabase.from("demo_sales_workspaces")
    .select("id").eq("owner_id", user.id).maybeSingle();
  if (error) return <Empty title="Sales demo is unavailable">Try again later.</Empty>;
  if (!workspace) return <OpenSalesDemo />;

  const params = await searchParams;
  const requested = readDealFilters(params);
  const [pipelineRows, stageRows] = await Promise.all([
    supabase.from("demo_sales_pipelines").select("id,name").eq("workspace_id", workspace.id).order("name_key"),
    supabase.from("demo_sales_pipeline_stages").select("id,pipeline_id,name,outcome,position").eq("workspace_id", workspace.id).order("position").order("name_key"),
  ]);
  if (pipelineRows.error || stageRows.error) return <Empty title="Could not load pipelines">Refresh the page to try again.</Empty>;
  const pipelines = pipelineRows.data as DemoPipeline[];
  const customStages = stageRows.data as DemoPipelineStage[];
  if (requested.pipeline && !pipelines.some((pipeline) => pipeline.id === requested.pipeline)) {
    return <Empty title="Pipeline not available"><a href="/crm/sales-demo">Back to Sales</a></Empty>;
  }
  const pipelineStages = demoStageOptions(requested.pipeline, customStages);
  const filters = {
    ...requested,
    stage: pipelineStages.some((stage) => stage.id === requested.stage) ? requested.stage : null,
  };
  const layout: DealLayout = params.layout === "list" ? "list" : "board";
  const today = formatDateKeyIST();
  const cursor = layout === "list" && typeof params.cursor === "string" && uuid.test(params.cursor) ? params.cursor : null;
  const dealId = typeof params.deal === "string" && uuid.test(params.deal) ? params.deal : null;
  const stages = pipelineStages.filter((stage) => !filters.stage || stage.id === filters.stage);
  const pageSize = layout === "list" ? 25 : 20;
  const pageStages = layout === "list" ? [filters.stage] : stages.map((stage) => stage.id);
  const dealPage = (stage: string | null) => supabase.rpc("demo_sales_pipeline_deal_page", {
    p_workspace: workspace.id,
    p_pipeline: filters.pipeline,
    p_pipeline_stage: filters.pipeline ? stage : null,
    p_today: today,
    p_search: filters.q,
    p_stage: filters.pipeline ? null : stage,
    p_owner: filters.owner,
    p_follow_up: filters.followUp,
    p_cursor: cursor,
    p_limit: pageSize + 1,
  });

  const [accounts, contacts, pages, enquiries, views, counts, selected] = await Promise.all([
    supabase.from("demo_sales_accounts").select("id,name,industry").eq("workspace_id", workspace.id).order("name"),
    supabase.from("demo_sales_contacts").select("id,name,email,job_title,account_id").eq("workspace_id", workspace.id).order("name"),
    Promise.all(pageStages.map(dealPage)),
    supabase.from("demo_sales_enquiries").select(demoEnquiryColumns).eq("workspace_id", workspace.id).not("deal_id", "is", null),
    supabase.from("demo_sales_saved_views").select("id,name,layout,q,stage,owner_filter,follow_up,pipeline_id,pipeline_stage_id").eq("workspace_id", workspace.id).order("name_key"),
    supabase.rpc("demo_sales_account_deal_counts", { p_workspace: workspace.id }),
    dealId ? supabase.from("demo_sales_deals").select(dealColumns).eq("workspace_id", workspace.id).eq("id", dealId).maybeSingle() : null,
  ]);
  if (accounts.error || contacts.error || pages.some((page) => page.error) || enquiries.error || views.error || counts.error || selected?.error) {
    return <Empty title="Could not load the Sales demo">Refresh the page to try again.</Empty>;
  }

  const rows = pages.map((page) => (page.data ?? []) as DemoDealRow[]);
  const deals = rows.flatMap((page) => page.slice(0, pageSize));
  const moreStages = layout === "board" ? stages.filter((_, i) => rows[i].length > pageSize).map((stage) => stage.id) : [];
  const nextCursor = layout === "list" && rows[0].length > pageSize ? rows[0][pageSize - 1].id : undefined;
  const activityDeal = (selected?.data ?? undefined) as DemoDeal | undefined;
  return <SalesDemo key={activityDeal?.id ?? "pipeline"} accounts={accounts.data as DemoAccount[]}
    contacts={contacts.data as DemoContact[]} deals={deals} activityDeal={activityDeal} enquiries={enquiries.data as DemoEnquiry[]}
    views={views.data as DemoSavedView[]} counts={counts.data as { account_id: string; deal_count: number }[]}
    today={today} filters={filters} layout={layout} moreStages={moreStages}
    pipelines={pipelines} customStages={customStages} stages={pipelineStages}
    nextHref={nextCursor ? dealViewHref(layout, filters, nextCursor) : undefined}
    firstHref={cursor ? dealViewHref(layout, filters) : undefined} />;
}
