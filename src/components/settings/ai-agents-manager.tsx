"use client";

import { useState } from "react";
import { Loader2, Lock, Pencil, Plus } from "lucide-react";
import { saveAiAgent } from "@/lib/actions/settings-actions";
import { ACTOR_LABELS, PROVIDER_LABELS } from "@/lib/constants";
import type { AiAgent, AiProvider } from "@/lib/types/crm";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ActiveToggle, Check, Field, NativeSelect, Section, TextInput, td, th, useAction } from "./ui";

const providerOptions = (Object.keys(PROVIDER_LABELS) as AiProvider[]).map((p) => ({ value: p, label: PROVIDER_LABELS[p] }));
const kindOptions = [
  { value: "ai_caller", label: ACTOR_LABELS.ai_caller },
  { value: "ai_chatbot", label: ACTOR_LABELS.ai_chatbot },
];

export function AiAgentsManager({ agents, isGroupAdmin }: { agents: AiAgent[]; isGroupAdmin: boolean }) {
  const [editing, setEditing] = useState<AiAgent | "new" | null>(null);
  const { pending, run } = useAction();
  const canEdit = (a: AiAgent) => a.company_id !== null || isGroupAdmin;
  const sorted = [...agents].sort(
    (a, b) => Number(a.company_id !== null) - Number(b.company_id !== null) || a.name.localeCompare(b.name)
  );

  return (
    <Section
      title="AI agents"
      description={
        isGroupAdmin
          ? "Group-wide agents serve every company; company agents only this one."
          : "Group-wide agents are managed by TSG. You can add agents for this company."
      }
      actions={
        <Button size="sm" onClick={() => setEditing("new")}>
          <Plus /> Add agent
        </Button>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className={th()}>Name</th>
              <th className={th()}>Provider</th>
              <th className={th()}>Kind</th>
              <th className={th()}>Scope</th>
              <th className={th()}>Status</th>
              <th className={th()} />
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-sm text-slate-500">
                  No AI agents.
                </td>
              </tr>
            )}
            {sorted.map((a) => (
              <tr key={a.id} className="border-t">
                <td className={td("font-medium text-slate-900")}>{a.name}</td>
                <td className={td()}>{PROVIDER_LABELS[a.provider]}</td>
                <td className={td()}>{ACTOR_LABELS[a.kind]}</td>
                <td className={td("text-slate-600")}>{a.company_id === null ? "Group-wide" : "This company"}</td>
                <td className={td()}>
                  <ActiveToggle
                    active={a.active}
                    disabled={pending}
                    onToggle={
                      canEdit(a)
                        ? () =>
                            run(() =>
                              saveAiAgent({
                                id: a.id,
                                group_wide: a.company_id === null,
                                name: a.name,
                                provider: a.provider,
                                kind: a.kind,
                                active: !a.active,
                              })
                            )
                        : undefined
                    }
                  />
                </td>
                <td className={td("text-right")}>
                  {canEdit(a) ? (
                    <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => setEditing(a)}>
                      <Pencil /> Edit
                    </Button>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                      <Lock className="h-3 w-3" /> Read-only
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <AgentDialog
          key={editing === "new" ? "new" : editing.id}
          agent={editing === "new" ? null : editing}
          isGroupAdmin={isGroupAdmin}
          onClose={() => setEditing(null)}
        />
      )}
    </Section>
  );
}

function AgentDialog({
  agent,
  isGroupAdmin,
  onClose,
}: {
  agent: AiAgent | null;
  isGroupAdmin: boolean;
  onClose: () => void;
}) {
  const [f, setF] = useState({
    name: agent?.name ?? "",
    provider: (agent?.provider ?? "rootle") as AiProvider,
    kind: (agent?.kind ?? "ai_caller") as AiAgent["kind"],
    active: agent?.active ?? true,
    group_wide: agent ? agent.company_id === null : false,
  });
  const { pending, run } = useAction();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    run(() => saveAiAgent({ id: agent?.id, ...f }), { success: "Agent saved.", onDone: onClose });
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{agent ? "Edit AI agent" : "Add AI agent"}</DialogTitle>
          <DialogDescription>Provider credentials are configured with the integration, not here.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <Field label="Name">
            <TextInput value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Provider">
              <NativeSelect
                value={f.provider}
                onChange={(e) => setF({ ...f, provider: e.target.value as AiProvider })}
                options={providerOptions}
              />
            </Field>
            <Field label="Kind">
              <NativeSelect
                value={f.kind}
                onChange={(e) => setF({ ...f, kind: e.target.value as AiAgent["kind"] })}
                options={kindOptions}
              />
            </Field>
          </div>
          {isGroupAdmin && !agent && (
            <Check
              label="Group-wide (available to every company)"
              checked={f.group_wide}
              onChange={(v) => setF({ ...f, group_wide: v })}
            />
          )}
          <Check label="Active" checked={f.active} onChange={(v) => setF({ ...f, active: v })} />
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={pending || f.name.trim().length < 2}>
              {pending && <Loader2 className="animate-spin" />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
