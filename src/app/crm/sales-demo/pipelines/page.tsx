import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Empty, PageHeader } from "@/components/crm/chips";
import { DemoPipelineSetup } from "@/components/crm/demo-pipeline-setup";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import type { DemoPipeline, DemoPipelineStage } from "@/lib/demo-sales";
import { createClient } from "@/lib/supabase/server";

export default async function SalesDemoPipelines() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data: workspace, error } = await supabase.from("demo_sales_workspaces")
    .select("id").eq("owner_id", user.id).maybeSingle();
  if (error) return <Empty title="Could not load the workspace">Refresh the page to try again.</Empty>;
  if (!workspace) return <Empty title="Open your Sales demo first"><Link href="/crm/sales-demo">Go to Sales demo</Link></Empty>;
  const [pipelines, stages] = await Promise.all([
    supabase.from("demo_sales_pipelines").select("id,name").eq("workspace_id", workspace.id).order("name_key"),
    supabase.from("demo_sales_pipeline_stages").select("id,pipeline_id,name,outcome,position").eq("workspace_id", workspace.id).order("position").order("name_key"),
  ]);
  return (
    <>
      <PageHeader title="Sales pipelines" description="Add a workflow and choose its open, won and lost stages.">
        <Button asChild variant="outline"><Link href="/crm/sales-demo"><ArrowLeft aria-hidden /> Sales workspace</Link></Button>
      </PageHeader>
      {pipelines.error || stages.error ? <Empty title="Could not load pipelines">Refresh the page to try again.</Empty> :
        <DemoPipelineSetup pipelines={pipelines.data as DemoPipeline[]} stages={stages.data as DemoPipelineStage[]} />}
    </>
  );
}
