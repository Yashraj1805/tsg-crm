import "server-only";

import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type {
  AiAgent,
  Branch,
  Company,
  LeadSource,
  Pipeline,
  Profile,
  Stage,
  StageReason,
  VehicleModel,
} from "@/lib/types/crm";

export type StageWithReasons = Stage & { reasons: StageReason[] };
export type PipelineWithStages = Pipeline & { stages: StageWithReasons[] };

export type CompanyConfig = {
  companies: Company[];
  pipelines: PipelineWithStages[];
  sources: LeadSource[];
  models: VehicleModel[];
  branches: Branch[];
  staff: Pick<Profile, "id" | "full_name" | "role" | "company_id" | "branch_id" | "manager_id" | "active">[];
  aiAgents: AiAgent[];
};

/**
 * Everything the lead screens need to label and filter: pipelines with their
 * stages and reasons, sources, models, branches, people, AI agents.
 * Small, read once per request. `companyId` null = every company the person
 * can see (only the group admin can see more than one).
 */
export const getCompanyConfig = cache(async (companyId: string | null): Promise<CompanyConfig> => {
  const supabase = await createClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped until types are generated
  const scoped = (q: any) => (companyId ? q.eq("company_id", companyId) : q);

  const [companies, pipelines, stages, reasons, sources, models, branches, staff, aiAgents] = await Promise.all([
    supabase.from("companies").select("*").order("code"),
    scoped(supabase.from("pipelines").select("*")).order("sort"),
    supabase.from("stages").select("*").order("sort"),
    supabase.from("stage_reasons").select("*").eq("active", true).order("sort"),
    scoped(supabase.from("lead_sources").select("*")).order("sort"),
    supabase.from("vehicle_models").select("*").order("sort"),
    scoped(supabase.from("branches").select("*")).order("name"),
    scoped(supabase.from("profiles").select("id, full_name, role, company_id, branch_id, manager_id, active")).order(
      "full_name"
    ),
    supabase.from("ai_agents").select("*").order("name"),
  ]);

  const reasonsByStage = new Map<string, StageReason[]>();
  for (const r of (reasons.data ?? []) as StageReason[]) {
    reasonsByStage.set(r.stage_id, [...(reasonsByStage.get(r.stage_id) ?? []), r]);
  }
  const stagesByPipeline = new Map<string, StageWithReasons[]>();
  for (const s of (stages.data ?? []) as Stage[]) {
    stagesByPipeline.set(s.pipeline_id, [
      ...(stagesByPipeline.get(s.pipeline_id) ?? []),
      { ...s, reasons: reasonsByStage.get(s.id) ?? [] },
    ]);
  }

  const modelRows = (models.data ?? []) as VehicleModel[];
  return {
    companies: (companies.data ?? []) as Company[],
    pipelines: ((pipelines.data ?? []) as Pipeline[]).map((p) => ({ ...p, stages: stagesByPipeline.get(p.id) ?? [] })),
    sources: (sources.data ?? []) as LeadSource[],
    models: companyId ? modelRows.filter((m) => m.company_id === companyId || m.company_id === null) : modelRows,
    branches: (branches.data ?? []) as Branch[],
    staff: (staff.data ?? []) as CompanyConfig["staff"],
    aiAgents: (aiAgents.data ?? []) as AiAgent[],
  };
});

/** id -> thing lookups for rendering lists. */
export function indexConfig(cfg: CompanyConfig) {
  const stage = new Map<string, StageWithReasons>();
  for (const p of cfg.pipelines) for (const s of p.stages) stage.set(s.id, s);
  return {
    company: new Map(cfg.companies.map((c) => [c.id, c])),
    pipeline: new Map(cfg.pipelines.map((p) => [p.id, p])),
    stage,
    reason: new Map(cfg.pipelines.flatMap((p) => p.stages.flatMap((s) => s.reasons.map((r) => [r.id, r] as const)))),
    source: new Map(cfg.sources.map((s) => [s.id, s])),
    model: new Map(cfg.models.map((m) => [m.id, m])),
    branch: new Map(cfg.branches.map((b) => [b.id, b])),
    person: new Map(cfg.staff.map((p) => [p.id, p])),
    ai: new Map(cfg.aiAgents.map((a) => [a.id, a])),
  };
}

export type ConfigIndex = ReturnType<typeof indexConfig>;
