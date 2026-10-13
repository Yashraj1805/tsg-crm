"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Loader2, Plus, Save, Trash2 } from "lucide-react";
import {
  addReason,
  addStage,
  deleteStage,
  reorderStage,
  setReasonActive,
  updatePipeline,
  updateStage,
} from "@/lib/actions/settings-actions";
import { PIPELINE_KIND_LABELS } from "@/lib/constants";
import type { Pipeline, Stage, StageCategory, StageReason } from "@/lib/types/crm";
import { Button } from "@/components/ui/button";
import { StageChip } from "@/components/crm/chips";
import { ActiveToggle, Check, Field, NativeSelect, Section, TextInput, td, th, useAction } from "./ui";

type StageRow = Stage & { reasons: StageReason[] };
type AgentOpt = { id: string; name: string; active: boolean; groupWide: boolean };

const CATEGORIES: { value: StageCategory; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "won", label: "Won" },
  { value: "lost", label: "Lost" },
  { value: "junk", label: "Junk" },
];

export function PipelineCard({ pipeline, agents }: { pipeline: Pipeline & { stages: StageRow[] }; agents: AgentOpt[] }) {
  return (
    <Section
      title={
        <span className="flex items-center gap-2">
          {pipeline.name}
          <span className="text-xs font-normal text-slate-500">{PIPELINE_KIND_LABELS[pipeline.kind]}</span>
          {!pipeline.active && <ActiveToggle active={false} />}
        </span>
      }
    >
      <PipelineSettings pipeline={pipeline} agents={agents} />
      <StagesTable pipelineId={pipeline.id} stages={pipeline.stages} />
    </Section>
  );
}

function PipelineSettings({ pipeline, agents }: { pipeline: Pipeline; agents: AgentOpt[] }) {
  const initial = {
    default_ai_agent_id: pipeline.default_ai_agent_id ?? "",
    first_response_minutes: String(pipeline.first_response_minutes),
    max_attempts: String(pipeline.max_attempts),
    retry_minutes: String(pipeline.retry_minutes),
    exhausted_stage_name: pipeline.exhausted_stage_name,
    exhausted_reason_label: pipeline.exhausted_reason_label,
    active: pipeline.active,
  };
  const [f, setF] = useState(initial);
  const { pending, run } = useAction();
  const dirty = JSON.stringify(f) !== JSON.stringify(initial);
  const set = (k: keyof typeof initial) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF((v) => ({ ...v, [k]: e.target.value }));

  function save(e: React.FormEvent) {
    e.preventDefault();
    run(
      () =>
        updatePipeline({
          id: pipeline.id,
          default_ai_agent_id: f.default_ai_agent_id,
          first_response_minutes: Number(f.first_response_minutes),
          max_attempts: Number(f.max_attempts),
          retry_minutes: Number(f.retry_minutes),
          exhausted_stage_name: f.exhausted_stage_name,
          exhausted_reason_label: f.exhausted_reason_label,
          active: f.active,
        }),
      { success: "Pipeline saved." }
    );
  }

  return (
    <form onSubmit={save} className="grid gap-3 border-b bg-slate-50/50 px-4 py-3 sm:grid-cols-2 lg:grid-cols-4">
      <Field label="Default AI agent" hint="New leads go to this agent first. None = round-robin to a person.">
        <NativeSelect
          value={f.default_ai_agent_id}
          onChange={set("default_ai_agent_id")}
          placeholder="None (people only)"
          options={agents.map((a) => ({
            value: a.id,
            label: `${a.name}${a.groupWide ? "" : " (company)"}${a.active ? "" : " — inactive"}`,
          }))}
        />
      </Field>
      <Field label="First response (minutes)" hint="When the first call is due if a person works it.">
        <TextInput type="number" min={0} value={f.first_response_minutes} onChange={set("first_response_minutes")} />
      </Field>
      <Field label="Max unreachable attempts">
        <TextInput type="number" min={1} value={f.max_attempts} onChange={set("max_attempts")} />
      </Field>
      <Field label="Retry after (minutes)">
        <TextInput type="number" min={1} value={f.retry_minutes} onChange={set("retry_minutes")} />
      </Field>
      <Field label="Exhausted → stage name" hint="Where a lead goes after the last failed attempt.">
        <TextInput value={f.exhausted_stage_name} onChange={set("exhausted_stage_name")} />
      </Field>
      <Field label="Exhausted → reason label">
        <TextInput value={f.exhausted_reason_label} onChange={set("exhausted_reason_label")} />
      </Field>
      <div className="flex items-end gap-4 sm:col-span-2">
        <div className="pb-2">
          <Check label="Pipeline active" checked={f.active} onChange={(v) => setF({ ...f, active: v })} />
        </div>
        <Button type="submit" size="sm" disabled={!dirty || pending} className="ml-auto">
          {pending ? <Loader2 className="animate-spin" /> : <Save />} Save settings
        </Button>
      </div>
    </form>
  );
}

function StagesTable({ pipelineId, stages }: { pipelineId: string; stages: StageRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className={th("w-8")} />
            <th className={th()}>Stage</th>
            <th className={th()}>Category</th>
            <th className={th()}>Needs a person</th>
            <th className={th()}>Order</th>
            <th className={th()} />
          </tr>
        </thead>
        <tbody>
          {stages.map((s, i) => (
            <StageItem key={s.id} stage={s} first={i === 0} last={i === stages.length - 1} />
          ))}
          <AddStageRow pipelineId={pipelineId} />
        </tbody>
      </table>
    </div>
  );
}

function StageItem({ stage, first, last }: { stage: StageRow; first: boolean; last: boolean }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(stage.name);
  const [category, setCategory] = useState<StageCategory>(stage.category);
  const [handoff, setHandoff] = useState(stage.is_handoff);
  const { pending, run } = useAction();
  const dirty = name !== stage.name || category !== stage.category || handoff !== stage.is_handoff;
  const activeReasons = stage.reasons.filter((r) => r.active).length;

  return (
    <>
      <tr className="border-t">
        <td className={td("pr-0")}>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label={open ? "Hide reasons" : "Show reasons"}
          >
            {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
        </td>
        <td className={td()}>
          <div className="flex items-center gap-2">
            <TextInput value={name} onChange={(e) => setName(e.target.value)} className="h-8 max-w-[14rem]" />
            <button type="button" onClick={() => setOpen((v) => !v)} className="text-xs text-slate-500 hover:underline">
              {activeReasons} reason{activeReasons === 1 ? "" : "s"}
            </button>
          </div>
        </td>
        <td className={td()}>
          <div className="flex items-center gap-2">
            <NativeSelect
              value={category}
              onChange={(e) => setCategory(e.target.value as StageCategory)}
              options={CATEGORIES}
              className="h-8 w-24"
            />
            <StageChip name={CATEGORIES.find((c) => c.value === category)?.label ?? category} category={category} />
          </div>
        </td>
        <td className={td()}>
          <Check label={<span className="text-xs text-slate-500">Handoff</span>} checked={handoff} onChange={setHandoff} />
        </td>
        <td className={td("whitespace-nowrap")}>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={first || pending}
            aria-label="Move up"
            onClick={() => run(() => reorderStage({ id: stage.id, direction: "up" }))}
          >
            <ArrowUp />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={last || pending}
            aria-label="Move down"
            onClick={() => run(() => reorderStage({ id: stage.id, direction: "down" }))}
          >
            <ArrowDown />
          </Button>
        </td>
        <td className={td("whitespace-nowrap text-right")}>
          <Button
            size="sm"
            className="h-8 px-3"
            disabled={!dirty || pending || !name.trim()}
            onClick={() =>
              run(() => updateStage({ id: stage.id, name, category, is_handoff: handoff }), { success: "Stage saved." })
            }
          >
            Save
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-slate-400 hover:text-rose-600"
            disabled={pending}
            aria-label="Delete stage"
            onClick={() => {
              if (confirm(`Delete the stage "${stage.name}"? This only works if no lead uses it.`)) {
                run(() => deleteStage(stage.id), { success: "Stage deleted." });
              }
            }}
          >
            <Trash2 />
          </Button>
        </td>
      </tr>
      {open && (
        <tr className="bg-slate-50/60">
          <td />
          <td colSpan={5} className="px-3 pb-3 pt-1">
            <Reasons stageId={stage.id} reasons={stage.reasons} />
          </td>
        </tr>
      )}
    </>
  );
}

function Reasons({ stageId, reasons }: { stageId: string; reasons: StageReason[] }) {
  const [label, setLabel] = useState("");
  const { pending, run } = useAction();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {reasons.length === 0 && <span className="text-xs text-slate-400">No reasons for this stage.</span>}
        {reasons.map((r) => (
          <button
            key={r.id}
            type="button"
            disabled={pending}
            title={r.active ? "Click to deactivate" : "Click to activate"}
            onClick={() => run(() => setReasonActive({ id: r.id, active: !r.active }))}
            className={
              r.active
                ? "rounded-md bg-white px-2 py-0.5 text-xs text-slate-700 ring-1 ring-inset ring-slate-200 hover:ring-rose-300"
                : "rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-400 line-through ring-1 ring-inset ring-slate-200 hover:ring-emerald-300"
            }
          >
            {r.label}
          </button>
        ))}
      </div>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => addReason({ stage_id: stageId, label }), { onDone: () => setLabel("") });
        }}
      >
        <TextInput
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Add a reason…"
          className="h-8 max-w-xs"
        />
        <Button type="submit" size="sm" variant="outline" className="h-8 px-3" disabled={!label.trim() || pending}>
          <Plus /> Add
        </Button>
        <span className="text-[11px] text-slate-400">Click a reason to deactivate or reactivate it.</span>
      </form>
    </div>
  );
}

function AddStageRow({ pipelineId }: { pipelineId: string }) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState<StageCategory>("open");
  const [handoff, setHandoff] = useState(false);
  const { pending, run } = useAction();
  return (
    <tr className="border-t bg-slate-50/40">
      <td />
      <td className={td()}>
        <TextInput
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New stage name"
          className="h-8 max-w-[14rem]"
        />
      </td>
      <td className={td()}>
        <NativeSelect
          value={category}
          onChange={(e) => setCategory(e.target.value as StageCategory)}
          options={CATEGORIES}
          className="h-8 w-24"
        />
      </td>
      <td className={td()}>
        <Check label={<span className="text-xs text-slate-500">Handoff</span>} checked={handoff} onChange={setHandoff} />
      </td>
      <td />
      <td className={td("text-right")}>
        <Button
          size="sm"
          variant="outline"
          className="h-8 px-3"
          disabled={!name.trim() || pending}
          onClick={() =>
            run(() => addStage({ pipeline_id: pipelineId, name, category, is_handoff: handoff }), {
              success: "Stage added.",
              onDone: () => {
                setName("");
                setCategory("open");
                setHandoff(false);
              },
            })
          }
        >
          <Plus /> Add stage
        </Button>
      </td>
    </tr>
  );
}
