"use client";

import Link from "next/link";
import { useState, useTransition, type FormEvent } from "react";
import { Columns3, List, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { removeDemoDealView, saveDemoDealView } from "@/lib/actions/demo-sales-actions";
import { DEAL_FOLLOW_UPS, SALES_DEMO_PATH, dealViewHref, type DealFilters, type DealLayout, type DemoSavedView } from "@/lib/demo-deal-views";
import { DEMO_SALES_OWNERS, type DemoStageOption } from "@/lib/demo-sales";

const selectClass = "h-10 w-full min-w-0 rounded-lg border border-input bg-white px-2 text-sm";

export function DemoDealFilters({ filters, layout, views, stages }: {
  filters: DealFilters;
  layout: DealLayout;
  views: DemoSavedView[];
  stages: DemoStageOption[];
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = new FormData(form).get("name");
    setError("");
    start(async () => {
      const result = await saveDemoDealView({ name, layout, filters });
      if (!result.ok) return setError(result.error);
      form.reset();
      toast.success("View saved");
    });
  }

  function remove(viewId: string) {
    setError("");
    start(async () => {
      const result = await removeDemoDealView(viewId);
      if (!result.ok) setError(result.error);
      else toast.success("View removed");
    });
  }

  return (
    <section aria-label="Deal views and filters" className="mb-4 space-y-4 rounded-xl border bg-white p-3 sm:p-4">
      <nav aria-label="Deal layout" className="flex flex-wrap gap-2">
        <Button asChild size="sm" variant={layout === "board" ? "secondary" : "outline"}>
          <Link href={dealViewHref("board", filters)} aria-current={layout === "board" ? "page" : undefined}><Columns3 aria-hidden /> Board</Link>
        </Button>
        <Button asChild size="sm" variant={layout === "list" ? "secondary" : "outline"}>
          <Link href={dealViewHref("list", filters)} aria-current={layout === "list" ? "page" : undefined}><List aria-hidden /> Deals List</Link>
        </Button>
      </nav>
      <form method="get" action={SALES_DEMO_PATH} className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
        {layout === "list" && <input type="hidden" name="layout" value="list" />}
        {filters.pipeline && <input type="hidden" name="pipeline" value={filters.pipeline} />}
        <label className="grid min-w-0 gap-1 text-sm font-medium">
          Search deals
          <Input name="q" defaultValue={filters.q} placeholder="Deal, account or contact" maxLength={120} />
        </label>
        <label className="grid min-w-0 gap-1 text-sm font-medium">
          Stage
          <select className={selectClass} name="stage" defaultValue={filters.stage ?? ""}>
            <option value="">All stages</option>
            {stages.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-sm font-medium">
          Owner
          <select className={selectClass} name="owner" defaultValue={filters.owner ?? ""}>
            <option value="">All owners</option>
            <option value="unassigned">Unassigned</option>
            {Object.entries(DEMO_SALES_OWNERS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-sm font-medium">
          Follow-up
          <select className={selectClass} name="followUp" defaultValue={filters.followUp ?? ""}>
            <option value="">Any follow-up</option>
            {Object.entries(DEAL_FOLLOW_UPS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="submit">Apply filters</Button>
          <Button variant="ghost" asChild><Link href={dealViewHref(layout, { ...filters, q: "", stage: null, owner: null, followUp: null })}>Reset</Link></Button>
        </div>
      </form>
      <details className="border-t pt-3" open={views.length ? true : undefined}>
        <summary className="cursor-pointer text-sm font-semibold text-primary">Saved views</summary>
        <form onSubmit={save} className="mt-3 flex max-w-xl flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 basis-44 gap-1 text-sm font-medium">
            Save current view
            <Input name="name" placeholder="View name" required maxLength={60} />
          </label>
          <Button type="submit" variant="outline" disabled={pending}>Save view</Button>
        </form>
        {error && <p className="mt-2 text-sm text-destructive" role="alert">{error}</p>}
        {views.length > 0 && <ul className="mt-3 flex flex-wrap gap-2">
          {views.map((view) => (
            <li key={view.id} className="flex max-w-full items-center rounded-lg border bg-background">
              <Link className="min-w-0 break-words px-3 py-2 text-sm font-medium text-primary hover:underline"
                href={dealViewHref(view.layout, { pipeline: view.pipeline_id, q: view.q, stage: view.pipeline_stage_id ?? view.stage, owner: view.owner_filter, followUp: view.follow_up })}>
                {view.name}
              </Link>
              <Button type="button" size="icon" variant="ghost" className="size-9 shrink-0" disabled={pending}
                aria-label={`Remove view ${view.name}`} onClick={() => remove(view.id)}><Trash2 aria-hidden /></Button>
            </li>
          ))}
        </ul>}
      </details>
    </section>
  );
}
