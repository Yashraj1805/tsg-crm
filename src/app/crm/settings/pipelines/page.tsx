import { createClient } from "@/lib/supabase/server";
import { getCompanyConfig } from "@/lib/crm-data";
import type { StageReason } from "@/lib/types/crm";
import { Empty, PageHeader } from "@/components/crm/chips";
import { PipelineCard } from "@/components/settings/pipeline-card";
import { PickCompany, settingsScope } from "../_shared";

const AI_STAGE_NAMES = ["Not Reachable", "Follow-up", "Appointment", "Test Drive", "Lost", "Junk"];

export default async function PipelinesSettingsPage() {
  const { companyId } = await settingsScope();
  const title = "Pipelines";
  if (!companyId) return <PickCompany title={title} description="Stages, reasons and AI-first settings." />;

  const cfg = await getCompanyConfig(companyId);
  const stageIds = cfg.pipelines.flatMap((p) => p.stages.map((s) => s.id));

  // The shared config only carries active reasons; settings shows them all.
  const supabase = await createClient();
  const { data: reasonRows } = stageIds.length
    ? await supabase.from("stage_reasons").select("*").in("stage_id", stageIds).order("sort").order("label")
    : { data: [] };
  const reasonsByStage: Record<string, StageReason[]> = {};
  for (const r of (reasonRows ?? []) as StageReason[]) (reasonsByStage[r.stage_id] ??= []).push(r);

  const agents = cfg.aiAgents
    .filter((a) => a.company_id === null || a.company_id === companyId)
    .map((a) => ({ id: a.id, name: a.name, active: a.active, groupWide: a.company_id === null }));
  const company = cfg.companies.find((c) => c.id === companyId);

  return (
    <>
      <PageHeader
        title={title}
        description={`Stages, reasons and AI-first settings for ${company?.name ?? "this company"}.`}
      />
      <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <p className="font-medium">AI outcome rules find stages by name.</p>
        <p className="mt-0.5 text-amber-800">
          When an AI call ends, its outcome rule moves the lead to the stage with a given name in that lead&apos;s
          pipeline (and picks the reason by its label). Renaming {AI_STAGE_NAMES.map((n) => `"${n}"`).join(", ")}{" "}
          changes which leads the AI rules can move: a pipeline without a stage of that name leaves the lead where it
          is. The same goes for the exhausted stage and reason set on each pipeline.
        </p>
      </div>
      {cfg.pipelines.length === 0 ? (
        <Empty title="No pipelines for this company" />
      ) : (
        <div className="space-y-6">
          {cfg.pipelines.map((p) => (
            <PipelineCard
              key={p.id}
              pipeline={{ ...p, stages: p.stages.map((s) => ({ ...s, reasons: reasonsByStage[s.id] ?? [] })) }}
              agents={agents}
            />
          ))}
        </div>
      )}
    </>
  );
}
