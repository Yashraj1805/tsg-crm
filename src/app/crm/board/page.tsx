import Link from "next/link";
import type { Metadata } from "next";
import { ArrowUpRight, Bot, CalendarClock, Flame } from "lucide-react";
import { activeCompanyId, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Lead, Pipeline, Stage } from "@/lib/types/crm";
import { cn, displayPhone, embed, formatCount, relativeTime } from "@/lib/utils";
import { Empty, PageHeader } from "@/components/crm/chips";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Pipeline board" };

const CARDS_PER_STAGE = 20;
const CLOSED_WINDOW_DAYS = 30;
const CLOSED_COUNT_LIMIT = 100;

type Card = Pick<Lead, "id" | "lead_no" | "temperature" | "handler" | "owner_id" | "ai_agent_id" | "needs_human" | "next_followup_at" | "interest_model_id"> & {
  customer: unknown;
  owner: unknown;
  agent: unknown;
  model: unknown;
};

/**
 * One bounded read per stage using the open or closed partial index.
 */
export default async function BoardPage({ searchParams }: { searchParams: Promise<{ pipeline?: string }> }) {
  const s = await requireUser();
  const { pipeline: wanted } = await searchParams;
  const companyId = await activeCompanyId(s);
  const supabase = await createClient();
  let pipelineQuery = supabase.from("pipelines").select("id, name, company:companies!pipelines_company_id_fkey(code)").eq("active", true).order("sort");
  if (companyId) pipelineQuery = pipelineQuery.eq("company_id", companyId);
  const { data: pipelineRows, error: pipelinesError } = await pipelineQuery;
  const pipelines = (pipelineRows ?? []) as (Pick<Pipeline, "id" | "name"> & { company: unknown })[];
  const pipeline = pipelines.find((p) => p.id === wanted) ?? pipelines[0];
  if (pipelinesError || !pipeline) {
    return <><PageHeader title="Pipeline board" /><Empty title={pipelinesError ? "Could not load pipelines" : "No pipelines yet"} /></>;
  }

  const { data: stageRows, error: stagesError } = await supabase
    .from("stages").select("id, name, category").eq("pipeline_id", pipeline.id).order("sort");
  const stages = (stageRows ?? []) as Pick<Stage, "id" | "name" | "category">[];
  const now = Date.now();
  const since = new Date(now - CLOSED_WINDOW_DAYS * 86400000).toISOString();

  const columns = await Promise.all(
    stages.map(async (st) => {
      const open = st.category === "open";
      const query = supabase.from("leads")
        .select(open
          ? "id, lead_no, temperature, handler, owner_id, ai_agent_id, needs_human, next_followup_at, interest_model_id, customer:customers(full_name, phone), owner:profiles!leads_owner_id_fkey(full_name), agent:ai_agents(name), model:vehicle_models(model)"
          : "id")
        .eq("pipeline_id", pipeline.id)
        .eq("stage_id", st.id);
      // Match the predicates of leads_pipeline_stage_idx and leads_pipeline_closed_idx.
      const { data, error } = await (open
        ? query.eq("stage_category", "open").order("created_at", { ascending: false }).limit(CARDS_PER_STAGE + 1)
        : query.neq("stage_category", "open").gte("stage_changed_at", since)
            .order("stage_changed_at", { ascending: false }).limit(CLOSED_COUNT_LIMIT + 1));
      const rows = (data ?? []) as unknown as Card[];
      const limit = open ? CARDS_PER_STAGE : CLOSED_COUNT_LIMIT;
      return {
        stage: st,
        count: Math.min(rows.length, limit),
        more: rows.length > limit,
        failed: Boolean(error),
        cards: open ? rows.slice(0, limit) : [],
      };
    })
  );

  return (
    <>
      <PageHeader title="Pipeline board" description="Review recent leads by stage. Closed stages cover the last 30 days." />
      <form method="get" className="mb-5 flex flex-wrap items-end gap-3 rounded-xl border bg-white p-4">
        <div className="w-full max-w-sm space-y-1.5">
          <label htmlFor="board-pipeline" className="block text-sm font-semibold">Pipeline</label>
          <select id="board-pipeline" name="pipeline" defaultValue={pipeline.id} className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm">
            {pipelines.map((p) => (
              <option key={p.id} value={p.id}>{companyId ? "" : `${embed<{ code: string }>(p.company)?.code ?? ""} · `}{p.name}</option>
            ))}
          </select>
        </div>
        <Button type="submit" variant="outline">View pipeline</Button>
      </form>

      {stagesError ? <Empty title="Could not load stages">Reload the board to try again.</Empty> : stages.length === 0 ? <Empty title="No stages in this pipeline" /> : (
        <div role="region" aria-label="Pipeline stages" tabIndex={0} className="grid gap-3 focus-visible:-outline-offset-2 sm:flex sm:snap-x sm:items-start sm:overflow-x-auto sm:pb-4">
          {columns.map(({ stage, count, more, failed, cards }) => (
            <section key={stage.id} aria-label={stage.name} className="min-w-0 overflow-hidden rounded-xl border bg-white sm:w-64 sm:shrink-0 sm:snap-start">
              <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
                <h2 className="break-words text-sm font-semibold">{stage.name}</h2>
                {!failed && <span className={cn("rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums", stage.category === "won" ? "bg-emerald-50 text-emerald-700" : "bg-secondary text-primary")}>{formatCount(count)}{more ? "+" : ""}</span>}
              </div>
              {failed ? (
                <p className="p-4 text-sm text-rose-700">Could not load this stage. Reload the board to retry.</p>
              ) : stage.category !== "open" ? (
                <p className="p-4 text-sm text-muted-foreground">Closed in the last {CLOSED_WINDOW_DAYS} days</p>
              ) : cards.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">No leads in this stage.</p>
              ) : (
                <ul className="divide-y">
                  {cards.map((card) => {
                    const customer = embed<{ full_name: string | null; phone: string }>(card.customer);
                    const model = embed<{ model: string }>(card.model)?.model;
                    const owner = embed<{ full_name: string }>(card.owner)?.full_name;
                    const agent = embed<{ name: string }>(card.agent)?.name;
                    const due = card.next_followup_at;
                    const overdue = due && new Date(due).getTime() < now;

                    return (
                      <li key={card.id}>
                        <Link href={`/crm/leads/${card.id}`} prefetch={false} className="block px-4 py-3 text-sm hover:bg-background focus-visible:-outline-offset-2">
                          <div className="flex items-start gap-2">
                            <span className="min-w-0 flex-1 break-words font-semibold text-primary">{customer?.full_name ?? displayPhone(customer?.phone)}</span>
                            {card.temperature === "hot" && <Flame className="mt-0.5 size-4 shrink-0 text-rose-600" aria-label="Hot lead" />}
                            <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                          </div>
                          <p className="mt-0.5 break-words text-xs text-muted-foreground">{card.lead_no}{model ? ` · ${model}` : ""}</p>
                          <p className="mt-2 flex items-center gap-1.5 break-words text-xs text-slate-700">
                            {card.handler === "human" ? owner ?? "Unassigned" : <><Bot className="size-3.5 shrink-0 text-primary" aria-hidden /> {agent ?? "AI"}</>}
                          </p>
                          {due && <p className={cn("mt-1 flex items-center gap-1.5 text-xs", overdue ? "text-rose-700" : "text-muted-foreground")}><CalendarClock className="size-3.5" aria-hidden /> Follow-up {relativeTime(due, now)}</p>}
                          {card.needs_human && <p className="mt-1 text-xs font-medium text-amber-800">Needs a person</p>}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
              {stage.category === "open" && more && (
                <Link href={`/crm/leads?pipeline=${pipeline.id}&stage=${stage.id}`} prefetch={false} className="block border-t px-4 py-3 text-sm font-semibold text-primary hover:bg-background focus-visible:-outline-offset-2">View all leads in this stage</Link>
              )}
            </section>
          ))}
        </div>
      )}
    </>
  );
}
