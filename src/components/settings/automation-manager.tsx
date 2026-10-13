"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  deleteAutomationRule,
  saveAutomationRule,
  setAutomationRuleActive,
  type AutomationAction,
} from "@/lib/actions/settings-actions";
import { PIPELINE_KIND_LABELS, PIPELINE_KINDS } from "@/lib/constants";
import type { AutomationRule, PipelineKind } from "@/lib/types/crm";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ActiveToggle, Check, Field, MultiPick, NativeSelect, Section, TextInput, td, th, useAction } from "./ui";

type Opt = { value: string; label: string };
type Options = {
  pools: Opt[];
  agents: Opt[];
  sources: Opt[];
  stageNames: Opt[];
  branches: Opt[];
  models: Opt[];
};

type Trigger = AutomationRule["trigger"];
const TRIGGERS: { value: Trigger; label: string }[] = [
  { value: "lead_created", label: "Lead created" },
  { value: "stage_changed", label: "Stage changed" },
  { value: "handoff", label: "Handed to a person" },
];

type ActionType = AutomationAction["type"];
const ACTION_TYPES: { value: ActionType; label: string }[] = [
  { value: "assign_pool", label: "Assign from a pool" },
  { value: "assign_ai_agent", label: "Give to an AI agent" },
  { value: "set_temperature", label: "Set temperature" },
  { value: "create_task", label: "Create a task" },
  { value: "handoff", label: "Hand off to a person" },
  { value: "notify_owner", label: "Notify the owner" },
];

const TASK_KINDS = [
  { value: "call", label: "Call" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "visit", label: "Visit" },
  { value: "test_drive", label: "Test drive" },
  { value: "other", label: "Other" },
];
const TEMPS = [
  { value: "hot", label: "Hot" },
  { value: "warm", label: "Warm" },
  { value: "cold", label: "Cold" },
];

const CONDITION_KEYS = ["pipeline_kinds", "source_codes", "temperatures", "stage_names", "branch_ids", "model_ids"] as const;
type ConditionKey = (typeof CONDITION_KEYS)[number];
type Conditions = Record<ConditionKey, string[]>;

/** Editable draft of one action; converted to the exact schema shape on save. */
type DraftAction = {
  type: ActionType;
  pool_id: string;
  ai_agent_id: string;
  value: string;
  title: string;
  kind: string;
  due_minutes: string;
  reason: string;
};

const blankAction = (type: ActionType = "assign_pool"): DraftAction => ({
  type,
  pool_id: "",
  ai_agent_id: "",
  value: "hot",
  title: "",
  kind: "call",
  due_minutes: "30",
  reason: "",
});

function toDraft(a: Record<string, unknown>): DraftAction {
  const s = (k: string, d = "") => (a[k] === undefined || a[k] === null ? d : String(a[k]));
  const type = (ACTION_TYPES.some((t) => t.value === a.type) ? a.type : "assign_pool") as ActionType;
  return {
    type,
    pool_id: s("pool_id"),
    ai_agent_id: s("ai_agent_id"),
    value: s("value", "hot"),
    title: s("title"),
    kind: s("kind", "call"),
    due_minutes: s("due_minutes", "30"),
    reason: s("reason"),
  };
}

function fromDraft(d: DraftAction): AutomationAction {
  switch (d.type) {
    case "assign_pool":
      return { type: "assign_pool", pool_id: d.pool_id };
    case "assign_ai_agent":
      return { type: "assign_ai_agent", ai_agent_id: d.ai_agent_id };
    case "set_temperature":
      return { type: "set_temperature", value: d.value as "hot" | "warm" | "cold" };
    case "create_task":
      return {
        type: "create_task",
        title: d.title,
        kind: d.kind as "call",
        due_minutes: Number(d.due_minutes) || 0,
      };
    case "handoff":
      return { type: "handoff", reason: d.reason };
    case "notify_owner":
      return { type: "notify_owner", title: d.title };
  }
}

function label(list: Opt[], v: unknown) {
  return list.find((o) => o.value === v)?.label ?? "(missing)";
}

function summarise(rule: AutomationRule, o: Options) {
  const c = rule.conditions ?? {};
  const parts: string[] = [];
  const names = (key: ConditionKey, list: Opt[]) => (c[key] ?? []).map((v) => label(list, v)).join(" or ");
  if (c.pipeline_kinds?.length)
    parts.push(`pipeline is ${c.pipeline_kinds.map((k) => PIPELINE_KIND_LABELS[k as PipelineKind] ?? k).join(" or ")}`);
  if (c.source_codes?.length) parts.push(`source is ${names("source_codes", o.sources)}`);
  if (c.temperatures?.length) parts.push(`temperature is ${c.temperatures.join(" or ")}`);
  if (c.stage_names?.length) parts.push(`stage is ${c.stage_names.join(" or ")}`);
  if (c.branch_ids?.length) parts.push(`branch is ${names("branch_ids", o.branches)}`);
  if (c.model_ids?.length) parts.push(`model is ${names("model_ids", o.models)}`);

  const actions = (rule.actions ?? []).map((a) => {
    switch (a.type) {
      case "assign_pool":
        return `assign from pool ${label(o.pools, a.pool_id)}`;
      case "assign_ai_agent":
        return `give to ${label(o.agents, a.ai_agent_id)}`;
      case "set_temperature":
        return `set ${String(a.value)}`;
      case "create_task":
        return `task "${String(a.title)}" (${String(a.kind)}, due in ${String(a.due_minutes)} min)`;
      case "handoff":
        return `hand off: ${String(a.reason)}`;
      case "notify_owner":
        return `notify owner: ${String(a.title)}`;
      default:
        return `unknown action ${String(a.type)}`;
    }
  });
  return { when: parts.length ? `If ${parts.join(" and ")}` : "Always", then: actions.join("; ") || "nothing" };
}

export function AutomationManager({ rules, options }: { rules: AutomationRule[]; options: Options }) {
  const [editing, setEditing] = useState<AutomationRule | "new" | null>(null);
  const { pending, run } = useAction();
  const nextSort = rules.reduce((m, r) => Math.max(m, r.sort), 0) + 10;

  return (
    <Section
      title="Rules"
      description="They run inside the database when the trigger happens, for leads from any source."
      actions={
        <Button size="sm" onClick={() => setEditing("new")}>
          <Plus /> New rule
        </Button>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className={th()}>Sort</th>
              <th className={th()}>Name</th>
              <th className={th()}>When</th>
              <th className={th()}>Conditions → actions</th>
              <th className={th()}>Status</th>
              <th className={th()} />
            </tr>
          </thead>
          <tbody>
            {rules.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-sm text-slate-500">
                  No rules yet.
                </td>
              </tr>
            )}
            {rules.map((r) => {
              const s = summarise(r, options);
              return (
                <tr key={r.id} className="border-t align-top">
                  <td className={td("text-slate-500")}>{r.sort}</td>
                  <td className={td("font-medium text-slate-900")}>{r.name}</td>
                  <td className={td("whitespace-nowrap")}>{TRIGGERS.find((t) => t.value === r.trigger)?.label ?? r.trigger}</td>
                  <td className={td("max-w-xl text-xs text-slate-600")}>
                    <div>{s.when}</div>
                    <div className="text-slate-900">→ {s.then}</div>
                  </td>
                  <td className={td()}>
                    <ActiveToggle
                      active={r.active}
                      disabled={pending}
                      onToggle={() => run(() => setAutomationRuleActive({ id: r.id, active: !r.active }))}
                    />
                  </td>
                  <td className={td("whitespace-nowrap text-right")}>
                    <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => setEditing(r)}>
                      <Pencil /> Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-slate-400 hover:text-rose-600"
                      disabled={pending}
                      aria-label="Delete rule"
                      onClick={() => {
                        if (confirm(`Delete the rule "${r.name}"?`)) {
                          run(() => deleteAutomationRule(r.id), { success: "Rule deleted." });
                        }
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editing && (
        <RuleDialog
          key={editing === "new" ? "new" : editing.id}
          rule={editing === "new" ? null : editing}
          nextSort={nextSort}
          options={options}
          onClose={() => setEditing(null)}
        />
      )}
    </Section>
  );
}

function RuleDialog({
  rule,
  nextSort,
  options,
  onClose,
}: {
  rule: AutomationRule | null;
  nextSort: number;
  options: Options;
  onClose: () => void;
}) {
  const [name, setName] = useState(rule?.name ?? "");
  const [trigger, setTrigger] = useState<Trigger>(rule?.trigger ?? "lead_created");
  const [active, setActive] = useState(rule?.active ?? true);
  const [sort, setSort] = useState(String(rule?.sort ?? nextSort));
  const [conditions, setConditions] = useState<Conditions>(() => {
    const c = rule?.conditions ?? {};
    return Object.fromEntries(CONDITION_KEYS.map((k) => [k, Array.isArray(c[k]) ? c[k] : []])) as Conditions;
  });
  const [actions, setActions] = useState<DraftAction[]>(() =>
    rule?.actions?.length ? rule.actions.map(toDraft) : [blankAction()]
  );
  const { pending, run } = useAction();

  const setCond = (k: ConditionKey) => (v: string[]) => setConditions((c) => ({ ...c, [k]: v }));
  const setAction = (i: number, patch: Partial<DraftAction>) =>
    setActions((list) => list.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const move = (i: number, d: -1 | 1) =>
    setActions((list) => {
      const next = [...list];
      [next[i], next[i + d]] = [next[i + d], next[i]];
      return next;
    });

  // Keep values an older rule refers to selectable even if they're gone now.
  const withExtra = (list: Opt[], values: string[]) => [
    ...list,
    ...values.filter((v) => !list.some((o) => o.value === v)).map((v) => ({ value: v, label: `${v} (missing)` })),
  ];

  function submit(e: React.FormEvent) {
    e.preventDefault();
    run(
      () =>
        saveAutomationRule({
          id: rule?.id,
          name,
          trigger,
          active,
          sort: Number(sort) || 0,
          conditions: Object.fromEntries(Object.entries(conditions).filter(([, v]) => v.length > 0)),
          actions: actions.map(fromDraft),
        }),
      { success: rule ? "Rule saved." : "Rule created.", onDone: onClose }
    );
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{rule ? "Edit rule" : "New rule"}</DialogTitle>
          <DialogDescription>Leave a condition empty to match anything.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr_6rem]">
            <Field label="Name">
              <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Hot website leads to showroom" required />
            </Field>
            <Field label="When">
              <NativeSelect value={trigger} onChange={(e) => setTrigger(e.target.value as Trigger)} options={TRIGGERS} />
            </Field>
            <Field label="Sort">
              <TextInput type="number" min={0} value={sort} onChange={(e) => setSort(e.target.value)} />
            </Field>
          </div>

          <div className="space-y-3 rounded-lg border bg-slate-50/60 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Conditions (all must match)</p>
            <Field label="Pipeline kind">
              <MultiPick
                options={withExtra(
                  PIPELINE_KINDS.map((k) => ({ value: k, label: PIPELINE_KIND_LABELS[k] })),
                  conditions.pipeline_kinds
                )}
                value={conditions.pipeline_kinds}
                onChange={setCond("pipeline_kinds")}
              />
            </Field>
            <Field label="Source">
              <MultiPick
                options={withExtra(options.sources, conditions.source_codes)}
                value={conditions.source_codes}
                onChange={setCond("source_codes")}
                empty="No sources."
              />
            </Field>
            <Field label="Temperature">
              <MultiPick options={TEMPS} value={conditions.temperatures} onChange={setCond("temperatures")} />
            </Field>
            <Field label="Stage name" hint="Matches the stage of that name in any pipeline.">
              <MultiPick
                options={withExtra(options.stageNames, conditions.stage_names)}
                value={conditions.stage_names}
                onChange={setCond("stage_names")}
              />
            </Field>
            <Field label="Branch">
              <MultiPick
                options={withExtra(options.branches, conditions.branch_ids)}
                value={conditions.branch_ids}
                onChange={setCond("branch_ids")}
                empty="No branches."
              />
            </Field>
            <Field label="Model of interest">
              <MultiPick
                options={withExtra(options.models, conditions.model_ids)}
                value={conditions.model_ids}
                onChange={setCond("model_ids")}
                empty="No models."
              />
            </Field>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Then, in order</p>
            {actions.map((a, i) => (
              <div key={i} className="flex flex-wrap items-end gap-2 rounded-lg border p-2">
                <Field label={`Action ${i + 1}`} className="w-48">
                  <NativeSelect
                    value={a.type}
                    onChange={(e) => setActions((l) => l.map((x, j) => (j === i ? blankAction(e.target.value as ActionType) : x)))}
                    options={ACTION_TYPES}
                  />
                </Field>
                {a.type === "assign_pool" && (
                  <Field label="Pool" className="min-w-[12rem] flex-1">
                    <NativeSelect
                      value={a.pool_id}
                      onChange={(e) => setAction(i, { pool_id: e.target.value })}
                      placeholder="Pick a pool"
                      options={withExtra(options.pools, a.pool_id ? [a.pool_id] : [])}
                    />
                  </Field>
                )}
                {a.type === "assign_ai_agent" && (
                  <Field label="AI agent" className="min-w-[12rem] flex-1">
                    <NativeSelect
                      value={a.ai_agent_id}
                      onChange={(e) => setAction(i, { ai_agent_id: e.target.value })}
                      placeholder="Pick an agent"
                      options={withExtra(options.agents, a.ai_agent_id ? [a.ai_agent_id] : [])}
                    />
                  </Field>
                )}
                {a.type === "set_temperature" && (
                  <Field label="Temperature" className="w-32">
                    <NativeSelect value={a.value} onChange={(e) => setAction(i, { value: e.target.value })} options={TEMPS} />
                  </Field>
                )}
                {a.type === "create_task" && (
                  <>
                    <Field label="Task title" className="min-w-[12rem] flex-1">
                      <TextInput value={a.title} onChange={(e) => setAction(i, { title: e.target.value })} />
                    </Field>
                    <Field label="Kind" className="w-32">
                      <NativeSelect value={a.kind} onChange={(e) => setAction(i, { kind: e.target.value })} options={TASK_KINDS} />
                    </Field>
                    <Field label="Due in (min)" className="w-28">
                      <TextInput
                        type="number"
                        min={0}
                        value={a.due_minutes}
                        onChange={(e) => setAction(i, { due_minutes: e.target.value })}
                      />
                    </Field>
                  </>
                )}
                {a.type === "handoff" && (
                  <Field label="Reason" className="min-w-[12rem] flex-1">
                    <TextInput value={a.reason} onChange={(e) => setAction(i, { reason: e.target.value })} />
                  </Field>
                )}
                {a.type === "notify_owner" && (
                  <Field label="Notification title" className="min-w-[12rem] flex-1">
                    <TextInput value={a.title} onChange={(e) => setAction(i, { title: e.target.value })} />
                  </Field>
                )}
                <div className="ml-auto flex items-center">
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">
                    <ArrowUp />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    disabled={i === actions.length - 1}
                    onClick={() => move(i, 1)}
                    aria-label="Move down"
                  >
                    <ArrowDown />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-slate-400 hover:text-rose-600"
                    disabled={actions.length === 1}
                    onClick={() => setActions((l) => l.filter((_, j) => j !== i))}
                    aria-label="Remove action"
                  >
                    <X />
                  </Button>
                </div>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => setActions((l) => [...l, blankAction()])}>
              <Plus /> Add action
            </Button>
          </div>

          <DialogFooter className="items-center gap-2">
            <div className="mr-auto">
              <Check label="Active" checked={active} onChange={setActive} />
            </div>
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={pending || name.trim().length < 2}>
              {pending && <Loader2 className="animate-spin" />} Save rule
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
