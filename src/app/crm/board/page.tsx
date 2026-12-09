import Link from "next/link";
import type { Metadata } from "next";
import { Bot, Flame } from "lucide-react";
import { activeCompanyId, requireUser } from "@/lib/auth";
import { getCompanyConfig, indexConfig } from "@/lib/crm-data";
import { createClient } from "@/lib/supabase/server";
import type { Lead } from "@/lib/types/crm";
import { cn, displayPhone, embed, formatCount, relativeTime } from "@/lib/utils";
import { Empty, PageHeader } from "@/components/crm/chips";

export const metadata: Metadata = { title: "Pipeline board" };

const CARDS_PER_STAGE = 20;
const CLOSED_WINDOW_DAYS = 30;

type Card = Pick<Lead, "id" | "lead_no" | "temperature" | "handler" | "owner_id" | "ai_agent_id" | "needs_human" | "next_followup_at" | "interest_model_id"> & {
  customer: unknown;
};

/**
 * One column per stage. Open stages show their count and newest cards;
 * closed stages show only how many closed there in the last 30 days, since
 * all-time won/lost would be every lead the company ever had.
 */
export default async function BoardPage({ searchParams }: { searchParams: Promise<{ pipeline?: string }> }) {
  const s = await requireUser();
  const { pipeline: wanted } = await searchParams;
  const companyId = await activeCompanyId(s);
  const cfg = await getCompanyConfig(companyId);
  const ix = indexConfig(cfg);
  const pipelines = cfg.pipelines.filter((p) => p.active);
  const pipeline = pipelines.find((p) => p.id === wanted) ?? pipelines[0];
  if (!pipeline) return <Empty title="No pipelines yet" />;

  const supabase = await createClient();
  const since = new Date(Date.now() - CLOSED_WINDOW_DAYS * 86400000).toISOString();

  const columns = await Promise.all(
    pipeline.stages.map(async (st) => {
      const open = st.category === "open";
      let countQ = supabase
        .from("leads")
        .select("id", { count: "exact", head: true })
        .eq("pipeline_id", pipeline.id)
        .eq("stage_id", st.id);
      if (!open) countQ = countQ.gte("stage_changed_at", since);
      const cardsQ = open
        ? supabase
            .from("leads")
            .select("id, lead_no, temperature, handler, owner_id, ai_agent_id, needs_human, next_followup_at, interest_model_id, customer:customers(full_name, phone)")
            .eq("pipeline_id", pipeline.id)
            .eq("stage_id", st.id)
            .order("created_at", { ascending: false })
            .limit(CARDS_PER_STAGE)
        : null;
      const [{ count }, cards] = await Promise.all([countQ, cardsQ]);
      return { stage: st, count: count ?? 0, cards: ((cards?.data ?? []) as Card[]) };
    })
  );

  return (
    <>
      <PageHeader title="Pipeline board" description="Open stages with their newest leads. Closed stages count the last 30 days.">
        <div className="flex flex-wrap gap-1 rounded-lg border bg-white p-0.5 text-sm">
          {pipelines.map((p) => (
            <Link
              key={p.id}
              href={`?pipeline=${p.id}`}
              className={cn("rounded-md px-3 py-1", p.id === pipeline.id ? "bg-primary text-white" : "text-slate-600 hover:bg-slate-50")}
            >
              {companyId ? "" : `${ix.company.get(p.company_id)?.code} · `}
              {p.name}
            </Link>
          ))}
        </div>
      </PageHeader>

      <div role="region" aria-label="Pipeline stages" tabIndex={0} className="flex snap-x gap-3 overflow-x-auto pb-4 focus-visible:-outline-offset-2">
        {columns.map(({ stage, count, cards }) => (
          <div key={stage.id} className={cn("flex w-[min(17rem,80vw)] shrink-0 snap-start flex-col overflow-hidden rounded-xl border", stage.category === "open" ? "bg-slate-100/70" : "bg-white")}>
            <div className="flex items-center justify-between gap-2 border-b bg-white px-3 py-3">
              <span className="text-sm font-semibold">{stage.name}</span>
              <span
                className={cn(
                  "rounded-full px-2 text-xs font-medium",
                  stage.category === "won" ? "bg-emerald-100 text-emerald-700" : stage.category === "open" ? "bg-white text-slate-600" : "bg-slate-100 text-slate-500"
                )}
              >
                {formatCount(count)}
              </span>
            </div>
            <div className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto p-2">
              {stage.category !== "open" && <p className="px-1 py-2 text-xs text-slate-500">Closed in the last {CLOSED_WINDOW_DAYS} days</p>}
              {cards.map((c) => {
                const customer = embed<{ full_name: string | null; phone: string }>(c.customer);
                const model = c.interest_model_id ? ix.model.get(c.interest_model_id)?.model : null;
                const overdue = c.next_followup_at && new Date(c.next_followup_at) < new Date();
                return (
                  <Link
                    key={c.id}
                    href={`/crm/leads/${c.id}`}
                    className={cn("block rounded-lg border bg-white p-3 text-sm hover:border-primary/50", c.needs_human && "border-amber-300")}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate font-medium">{customer?.full_name ?? displayPhone(customer?.phone)}</span>
                      {c.temperature === "hot" && <Flame className="h-3.5 w-3.5 shrink-0 text-red-500" />}
                    </div>
                    <div className="text-xs text-slate-500">
                      {c.lead_no}
                      {model ? ` · ${model}` : ""}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-xs">
                      {c.handler === "human" ? (
                        <span className="truncate text-slate-600">{c.owner_id ? ix.person.get(c.owner_id)?.full_name : "Unassigned"}</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-violet-700">
                          <Bot className="h-3 w-3" /> {c.ai_agent_id ? ix.ai.get(c.ai_agent_id)?.name : "AI"}
                        </span>
                      )}
                      <span className={overdue ? "text-red-600" : "text-slate-400"}>{relativeTime(c.next_followup_at)}</span>
                    </div>
                  </Link>
                );
              })}
              {stage.category === "open" && count > cards.length && (
                <Link href={`/crm/leads?pipeline=${pipeline.id}&stage=${stage.id}`} className="px-1 py-1 text-xs text-primary hover:underline">
                  See all {formatCount(count)} →
                </Link>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
