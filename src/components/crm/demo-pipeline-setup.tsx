"use client";

import Link from "next/link";
import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addDemoPipeline, addDemoPipelineStage } from "@/lib/actions/demo-sales-actions";
import type { DemoPipeline, DemoPipelineStage } from "@/lib/demo-sales";
import type { ActionResult } from "@/lib/types/crm";

const outcomeLabels = { new: "Open", won: "Won", lost: "Lost" };

export function DemoPipelineSetup({ pipelines, stages }: { pipelines: DemoPipeline[]; stages: DemoPipelineStage[] }) {
  return (
    <div className="max-w-3xl space-y-4">
      <SetupForm submit={(fields) => addDemoPipeline(fields.name)} label="Add pipeline">
        <label className="grid min-w-0 flex-1 gap-1 text-sm font-medium">Pipeline name<Input name="name" required maxLength={60} /></label>
      </SetupForm>
      {pipelines.map((pipeline) => {
        const columns = stages.filter((stage) => stage.pipeline_id === pipeline.id);
        return (
          <section key={pipeline.id} aria-label={pipeline.name} className="space-y-3 rounded-xl border bg-white p-4">
            <div className="flex flex-wrap justify-between gap-2">
              <h2 className="break-words font-semibold">{pipeline.name}</h2>
              <Link href={`/crm/sales-demo?pipeline=${pipeline.id}`} className="text-sm font-medium text-primary hover:underline">Open board</Link>
            </div>
            {columns.length ? <ul className="divide-y">
              {columns.map((stage) => (
                <li key={stage.id} className="flex justify-between gap-3 py-2 text-sm">
                  <span className="break-words">{stage.position}. {stage.name}</span>
                  <span className="text-muted-foreground">{outcomeLabels[stage.outcome]}</span>
                </li>
              ))}
            </ul> : <p className="text-sm text-muted-foreground">Add a stage to start using this pipeline.</p>}
            <SetupForm submit={(fields) => addDemoPipelineStage({ ...fields, pipeline_id: pipeline.id })} label="Add stage">
              <label className="grid min-w-0 flex-1 gap-1 text-sm font-medium">Stage name<Input name="name" required maxLength={60} /></label>
              <label className="grid gap-1 text-sm font-medium">Stage type
                <select name="outcome" className="h-10 rounded-lg border border-input px-3">
                  {Object.entries(outcomeLabels).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>
              <label className="grid w-20 gap-1 text-sm font-medium">Order
                <Input key={columns.length} name="position" type="number" min={1} max={100} required defaultValue={Math.min(100, (columns.at(-1)?.position ?? 0) + 1)} />
              </label>
            </SetupForm>
          </section>
        );
      })}
    </div>
  );
}

function SetupForm({ children, submit, label }: {
  children: React.ReactNode;
  submit: (fields: Record<string, FormDataEntryValue>) => Promise<ActionResult>;
  label: string;
}) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    setError("");
    start(async () => {
      const result = await submit(fields);
      if (!result.ok) setError(result.error);
      else form.reset();
    });
  }

  return (
    <form onSubmit={save} className="flex flex-wrap items-end gap-3 rounded-lg border bg-background p-3">
      {children}
      <Button type="submit" disabled={pending}>{label}</Button>
      {error && <p role="alert" className="w-full text-sm text-destructive">{error}</p>}
    </form>
  );
}
