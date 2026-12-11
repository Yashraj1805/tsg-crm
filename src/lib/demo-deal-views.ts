import { DEMO_SALES_OWNERS, SALES_STAGES, type DemoDeal, type DemoSalesOwner, type SalesStage } from "@/lib/demo-sales";

export const SALES_DEMO_PATH = "/crm/sales-demo";
export const DEAL_FOLLOW_UPS = {
  overdue: "Overdue",
  scheduled: "Due today or later",
  none: "No open follow-up",
} as const;

export type DealLayout = "board" | "list";
export type DealFilters = {
  q: string;
  stage: SalesStage | null;
  owner: DemoSalesOwner | "unassigned" | null;
  followUp: keyof typeof DEAL_FOLLOW_UPS | null;
};
export type DemoDealRow = DemoDeal & { next_follow_up: string | null };
export type DemoSavedView = {
  id: string;
  name: string;
  layout: DealLayout;
  q: string;
  stage: DealFilters["stage"];
  owner_filter: DealFilters["owner"];
  follow_up: DealFilters["followUp"];
};

export function readDealFilters(params: Record<string, unknown>): DealFilters {
  const { q, stage, owner, followUp } = params;
  return {
    q: typeof q === "string" ? q.trim().slice(0, 120) : "",
    stage: SALES_STAGES.find((value) => value.id === stage)?.id ?? null,
    owner: owner === "unassigned" ? owner
      : (Object.keys(DEMO_SALES_OWNERS) as DemoSalesOwner[]).find((key) => key === owner) ?? null,
    followUp: (Object.keys(DEAL_FOLLOW_UPS) as (keyof typeof DEAL_FOLLOW_UPS)[]).find((key) => key === followUp) ?? null,
  };
}

export function dealViewHref(layout: DealLayout, filters?: DealFilters, cursor?: string) {
  const params = new URLSearchParams();
  if (layout === "list") params.set("layout", layout);
  if (filters?.q) params.set("q", filters.q);
  if (filters?.stage) params.set("stage", filters.stage);
  if (filters?.owner) params.set("owner", filters.owner);
  if (filters?.followUp) params.set("followUp", filters.followUp);
  if (cursor && layout === "list") params.set("cursor", cursor);
  return params.size ? `${SALES_DEMO_PATH}?${params}` : SALES_DEMO_PATH;
}
