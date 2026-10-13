"use client";

import { useState } from "react";
import { Loader2, Plus, X } from "lucide-react";
import { addPoolMember, createPool, removePoolMember, setPoolActive } from "@/lib/actions/staff-actions";
import { formatDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ActiveToggle, Field, NativeSelect, Section, TextInput, useAction } from "./ui";

export type PoolRow = {
  id: string;
  name: string;
  pipeline_id: string | null;
  branch_id: string | null;
  active: boolean;
  members: { profile_id: string; active: boolean; last_assigned_at: string | null }[] | null;
};

type Opt = { id: string; name: string };

export function PoolsManager({
  pools,
  pipelines,
  branches,
  staff,
}: {
  pools: PoolRow[];
  pipelines: Opt[];
  branches: Opt[];
  staff: { id: string; full_name: string; active: boolean }[];
}) {
  const [form, setForm] = useState({ name: "", pipeline_id: "", branch_id: "" });
  const { pending, run } = useAction();
  const pipelineName = new Map(pipelines.map((p) => [p.id, p.name]));
  const branchName = new Map(branches.map((b) => [b.id, b.name]));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    run(() => createPool(form), {
      success: "Pool created.",
      onDone: () => setForm({ name: "", pipeline_id: "", branch_id: "" }),
    });
  }

  return (
    <Section
      title="Round-robin pools"
      description="A lead nobody is working goes to the next person in the most specific active pool: pipeline + branch, then pipeline, then branch, then a company-wide pool."
    >
      <form onSubmit={submit} className="grid gap-3 border-b px-4 py-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
        <Field label="New pool name">
          <TextInput
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="e.g. Showroom CREs"
            required
          />
        </Field>
        <Field label="Pipeline">
          <NativeSelect
            value={form.pipeline_id}
            onChange={(e) => setForm({ ...form, pipeline_id: e.target.value })}
            placeholder="Any pipeline"
            options={pipelines.map((p) => ({ value: p.id, label: p.name }))}
          />
        </Field>
        <Field label="Branch">
          <NativeSelect
            value={form.branch_id}
            onChange={(e) => setForm({ ...form, branch_id: e.target.value })}
            placeholder="Any branch"
            options={branches.map((b) => ({ value: b.id, label: b.name }))}
          />
        </Field>
        <Button type="submit" size="sm" disabled={pending || form.name.trim().length < 2}>
          {pending ? <Loader2 className="animate-spin" /> : <Plus />} Add pool
        </Button>
      </form>

      {pools.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-slate-500">No pools yet.</p>
      ) : (
        <ul className="divide-y">
          {pools.map((p) => (
            <PoolItem
              key={p.id}
              pool={p}
              pipeline={p.pipeline_id ? pipelineName.get(p.pipeline_id) ?? "—" : "Any pipeline"}
              branch={p.branch_id ? branchName.get(p.branch_id) ?? "—" : "Any branch"}
              staff={staff}
            />
          ))}
        </ul>
      )}
    </Section>
  );
}

function PoolItem({
  pool,
  pipeline,
  branch,
  staff,
}: {
  pool: PoolRow;
  pipeline: string;
  branch: string;
  staff: { id: string; full_name: string; active: boolean }[];
}) {
  const [pick, setPick] = useState("");
  const { pending, run } = useAction();
  const members = pool.members ?? [];
  const memberIds = new Set(members.map((m) => m.profile_id));
  const name = new Map(staff.map((s) => [s.id, s]));
  const candidates = staff.filter((s) => s.active && !memberIds.has(s.id));

  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-slate-900">{pool.name}</span>
        <span className="text-xs text-slate-500">
          {pipeline} · {branch}
        </span>
        <ActiveToggle
          active={pool.active}
          disabled={pending}
          onToggle={() => run(() => setPoolActive({ id: pool.id, active: !pool.active }))}
        />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {members.length === 0 && <span className="text-xs text-slate-400">No members.</span>}
        {members.map((m) => {
          const person = name.get(m.profile_id);
          return (
            <span
              key={m.profile_id}
              className="inline-flex items-center gap-1 rounded-md bg-slate-100 py-0.5 pl-2 pr-1 text-xs text-slate-700"
              title="Last assigned"
            >
              {person?.full_name ?? "Unknown"}
              {person && !person.active && <span className="text-rose-600">(inactive)</span>}
              <span className="text-slate-400">· {m.last_assigned_at ? formatDateTime(m.last_assigned_at) : "never assigned"}</span>
              <button
                type="button"
                className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                disabled={pending}
                aria-label="Remove from pool"
                onClick={() => run(() => removePoolMember({ pool_id: pool.id, profile_id: m.profile_id }))}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          );
        })}
        <div className="flex items-center gap-1.5">
          <NativeSelect
            className="h-7 w-48 text-xs"
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            placeholder="Add a member…"
            options={candidates.map((s) => ({ value: s.id, label: s.full_name }))}
          />
          <Button
            size="sm"
            variant="outline"
            className="h-7 px-2 text-xs"
            disabled={!pick || pending}
            onClick={() =>
              run(() => addPoolMember({ pool_id: pool.id, profile_id: pick }), { onDone: () => setPick("") })
            }
          >
            Add
          </Button>
        </div>
      </div>
    </li>
  );
}
