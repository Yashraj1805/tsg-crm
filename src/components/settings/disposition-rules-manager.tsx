"use client";

import { useState } from "react";
import { CopyPlus, Loader2, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { deleteDispositionRule, saveDispositionRule } from "@/lib/actions/settings-actions";
import { PROVIDER_LABELS } from "@/lib/constants";
import type { AiProvider, DispositionRule } from "@/lib/types/crm";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TemperatureChip } from "@/components/crm/chips";
import { Check, Field, NativeSelect, Section, TextInput, td, th, useAction } from "./ui";

type Opt = { value: string; label: string };
const providerOptions = (Object.keys(PROVIDER_LABELS) as AiProvider[]).map((p) => ({ value: p, label: PROVIDER_LABELS[p] }));
const TEMPS = [
  { value: "hot", label: "Hot" },
  { value: "warm", label: "Warm" },
  { value: "cold", label: "Cold" },
];

type Draft = Omit<DispositionRule, "id" | "company_id"> & { id?: string; group_default: boolean };

export function DispositionRulesManager({
  groupRules,
  companyRules,
  pipelines,
  stageNames,
  isGroupAdmin,
}: {
  groupRules: DispositionRule[];
  companyRules: DispositionRule[];
  pipelines: Opt[];
  stageNames: string[];
  isGroupAdmin: boolean;
}) {
  const [editing, setEditing] = useState<Draft | null>(null);
  const { pending, run } = useAction();
  const pipelineName = new Map(pipelines.map((p) => [p.value, p.label]));

  const draftOf = (r: DispositionRule | null, group: boolean, asCopy = false): Draft => ({
    id: r && !asCopy ? r.id : undefined,
    group_default: group,
    code: r?.code ?? "",
    label: r?.label ?? "",
    pipeline_id: r && !asCopy ? r.pipeline_id : null,
    provider: r?.provider ?? null,
    target_stage_name: r?.target_stage_name ?? null,
    reason_label: r?.reason_label ?? null,
    set_temperature: r?.set_temperature ?? null,
    followup_minutes: r?.followup_minutes ?? null,
    counts_as_attempt: r?.counts_as_attempt ?? false,
    handoff: r?.handoff ?? false,
    mark_dnd: r?.mark_dnd ?? false,
  });

  const table = (rules: DispositionRule[], editable: boolean, group: boolean) => (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-slate-50">
          <tr>
            <th className={th()}>Code</th>
            <th className={th()}>Label</th>
            {!group && <th className={th()}>Pipeline</th>}
            <th className={th()}>Provider</th>
            <th className={th()}>Moves to</th>
            <th className={th()}>Temp.</th>
            <th className={th()}>Follow-up</th>
            <th className={th()}>Flags</th>
            <th className={th()} />
          </tr>
        </thead>
        <tbody>
          {rules.length === 0 && (
            <tr>
              <td colSpan={9} className="px-3 py-6 text-center text-sm text-slate-500">
                {group ? "No group defaults." : "No company overrides: the group defaults apply."}
              </td>
            </tr>
          )}
          {rules.map((r) => (
            <tr key={r.id} className="border-t">
              <td className={td("font-mono text-xs")}>{r.code}</td>
              <td className={td()}>{r.label}</td>
              {!group && (
                <td className={td("text-slate-600")}>{r.pipeline_id ? pipelineName.get(r.pipeline_id) ?? "—" : "All"}</td>
              )}
              <td className={td("text-slate-600")}>{r.provider ? PROVIDER_LABELS[r.provider] : "Any"}</td>
              <td className={td("text-slate-600")}>
                {r.target_stage_name ?? <span className="text-slate-400">stays</span>}
                {r.reason_label && <span className="block text-xs text-slate-400">{r.reason_label}</span>}
              </td>
              <td className={td()}>
                <TemperatureChip value={r.set_temperature} />
              </td>
              <td className={td("text-slate-600")}>{r.followup_minutes != null ? `${r.followup_minutes} min` : "—"}</td>
              <td className={td("text-xs text-slate-600")}>
                {[r.counts_as_attempt && "attempt", r.handoff && "handoff", r.mark_dnd && "DND"].filter(Boolean).join(", ") || "—"}
              </td>
              <td className={td("whitespace-nowrap text-right")}>
                {editable ? (
                  <>
                    <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => setEditing(draftOf(r, group))}>
                      <Pencil /> Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-slate-400 hover:text-rose-600"
                      disabled={pending}
                      aria-label="Delete rule"
                      onClick={() => {
                        if (confirm(`Delete the outcome rule "${r.code}"?`)) {
                          run(() => deleteDispositionRule(r.id), { success: "Rule deleted." });
                        }
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                    <Lock className="h-3 w-3" /> Read-only
                  </span>
                )}
                {group && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 px-2"
                    title="Create a company override for this code"
                    onClick={() => setEditing(draftOf(r, false, true))}
                  >
                    <CopyPlus /> Override
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="rounded-xl border bg-white px-4 py-3 text-sm text-slate-600">
        <p className="font-medium text-slate-900">How an outcome is matched</p>
        <p className="mt-1">
          When an AI call or chat posts a result code, the most specific rule for that code wins:{" "}
          <span className="font-medium text-slate-800">
            pipeline + provider → pipeline → company + provider → company → group default
          </span>
          . The rule moves the lead to the stage with the target name in its own pipeline (a pipeline without that stage
          keeps the lead where it is), picks the reason by label, and can set temperature, schedule the next follow-up,
          count an unreachable attempt, hand the lead to a person, or mark the customer do-not-disturb.
        </p>
      </div>

      <Section
        title="Company overrides"
        description="Change what a code does for this company, one pipeline, or one provider."
        actions={
          <Button size="sm" onClick={() => setEditing(draftOf(null, false))}>
            <Plus /> Add override
          </Button>
        }
      >
        {table(companyRules, true, false)}
      </Section>

      <Section
        title="Group defaults"
        description={isGroupAdmin ? "Apply to every company unless overridden." : "Set by TSG for every company. Override a code to change it here."}
        actions={
          isGroupAdmin ? (
            <Button size="sm" variant="outline" onClick={() => setEditing(draftOf(null, true))}>
              <Plus /> Add default
            </Button>
          ) : undefined
        }
      >
        {table(groupRules, isGroupAdmin, true)}
      </Section>

      {editing && (
        <RuleDialog
          key={editing.id ?? `new-${editing.code}-${editing.group_default}`}
          draft={editing}
          pipelines={pipelines}
          stageNames={stageNames}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function RuleDialog({
  draft,
  pipelines,
  stageNames,
  onClose,
}: {
  draft: Draft;
  pipelines: Opt[];
  stageNames: string[];
  onClose: () => void;
}) {
  const [f, setF] = useState({
    code: draft.code,
    label: draft.label,
    pipeline_id: draft.pipeline_id ?? "",
    provider: draft.provider ?? "",
    target_stage_name: draft.target_stage_name ?? "",
    reason_label: draft.reason_label ?? "",
    set_temperature: draft.set_temperature ?? "",
    followup_minutes: draft.followup_minutes != null ? String(draft.followup_minutes) : "",
    counts_as_attempt: draft.counts_as_attempt,
    handoff: draft.handoff,
    mark_dnd: draft.mark_dnd,
  });
  const { pending, run } = useAction();
  const text = (k: "code" | "label" | "target_stage_name" | "reason_label" | "followup_minutes") =>
    (e: React.ChangeEvent<HTMLInputElement>) =>
      setF({ ...f, [k]: k === "code" ? e.target.value.toLowerCase() : e.target.value });
  const codeOk = /^[a-z0-9_]+$/.test(f.code);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    run(
      () =>
        saveDispositionRule({
          id: draft.id,
          group_default: draft.group_default,
          code: f.code,
          label: f.label,
          pipeline_id: draft.group_default ? null : f.pipeline_id,
          provider: (f.provider || null) as AiProvider | null,
          target_stage_name: f.target_stage_name,
          reason_label: f.reason_label,
          set_temperature: (f.set_temperature || null) as "hot" | "warm" | "cold" | null,
          followup_minutes: f.followup_minutes === "" ? null : Number(f.followup_minutes),
          counts_as_attempt: f.counts_as_attempt,
          handoff: f.handoff,
          mark_dnd: f.mark_dnd,
        }),
      { success: "Outcome rule saved.", onDone: onClose }
    );
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {draft.id ? "Edit" : "New"} {draft.group_default ? "group default" : "company override"}
          </DialogTitle>
          <DialogDescription>Leave a field empty to leave that part of the lead unchanged.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <Field label="Code" hint={f.code && !codeOk ? "Lowercase letters, digits and _ only." : "What the AI sends, e.g. no_answer"}>
            <TextInput value={f.code} onChange={text("code")} className="font-mono" required />
          </Field>
          <Field label="Label">
            <TextInput value={f.label} onChange={text("label")} required />
          </Field>
          {!draft.group_default && (
            <Field label="Pipeline">
              <NativeSelect
                value={f.pipeline_id}
                onChange={(e) => setF({ ...f, pipeline_id: e.target.value })}
                placeholder="All pipelines"
                options={pipelines}
              />
            </Field>
          )}
          <Field label="Provider">
            <NativeSelect
              value={f.provider}
              onChange={(e) => setF({ ...f, provider: e.target.value })}
              placeholder="Any provider"
              options={providerOptions}
            />
          </Field>
          <Field label="Target stage name" hint="Matched by name in the lead's pipeline.">
            <TextInput value={f.target_stage_name} onChange={text("target_stage_name")} list="disposition-stage-names" />
            <datalist id="disposition-stage-names">
              {stageNames.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </Field>
          <Field label="Reason label" hint="Matched by label on the target stage.">
            <TextInput value={f.reason_label} onChange={text("reason_label")} />
          </Field>
          <Field label="Set temperature">
            <NativeSelect
              value={f.set_temperature}
              onChange={(e) => setF({ ...f, set_temperature: e.target.value })}
              placeholder="Don't change"
              options={TEMPS}
            />
          </Field>
          <Field label="Next follow-up in (minutes)" hint="Empty: retry interval for attempts, else unchanged.">
            <TextInput type="number" min={0} value={f.followup_minutes} onChange={text("followup_minutes")} />
          </Field>
          <div className="flex flex-wrap gap-4 sm:col-span-2">
            <Check
              label="Counts as an unreachable attempt"
              checked={f.counts_as_attempt}
              onChange={(v) => setF({ ...f, counts_as_attempt: v })}
            />
            <Check label="Hand off to a person" checked={f.handoff} onChange={(v) => setF({ ...f, handoff: v })} />
            <Check label="Mark customer DND" checked={f.mark_dnd} onChange={(v) => setF({ ...f, mark_dnd: v })} />
          </div>
          <DialogFooter className="gap-2 sm:col-span-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={pending || !codeOk || !f.label.trim()}>
              {pending && <Loader2 className="animate-spin" />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
