"use client";

import { useState } from "react";
import { AlertTriangle, Copy, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { createIntegration, setIntegrationActive } from "@/lib/actions/settings-actions";
import { PIPELINE_KIND_LABELS, PIPELINE_KINDS, PROVIDER_LABELS } from "@/lib/constants";
import type { AiProvider, Integration } from "@/lib/types/crm";
import { formatDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ActiveToggle, Field, NativeSelect, Section, TextInput, td, th, useAction } from "./ui";

type Opt = { value: string; label: string };
const providerOptions = (Object.keys(PROVIDER_LABELS) as AiProvider[]).map((p) => ({ value: p, label: PROVIDER_LABELS[p] }));
const kindOptions = PIPELINE_KINDS.map((k) => ({ value: k, label: PIPELINE_KIND_LABELS[k] }));
const PURPOSES = [
  { value: "intake", label: "Lead intake" },
  { value: "ai_outcome", label: "AI agent (due list + outcomes)" },
];

export function IntegrationsManager({
  integrations,
  sources,
  agents,
}: {
  integrations: Integration[];
  sources: Opt[];
  agents: Opt[];
}) {
  const [creating, setCreating] = useState(false);
  const [revealed, setRevealed] = useState<{ key: string; name: string } | null>(null);
  const { pending, run } = useAction();
  const sourceName = new Map(sources.map((s) => [s.value, s.label]));
  const agentName = new Map(agents.map((a) => [a.value, a.label]));

  return (
    <Section
      title="API keys"
      description="Each integration has its own key. Revoke a key by making it inactive; requests with it are refused at once."
      actions={
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus /> New integration
        </Button>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className={th()}>Name</th>
              <th className={th()}>Provider</th>
              <th className={th()}>Purpose</th>
              <th className={th()}>Key</th>
              <th className={th()}>Default source</th>
              <th className={th()}>Pipeline</th>
              <th className={th()}>AI agent</th>
              <th className={th()}>Last used</th>
              <th className={th()}>Status</th>
            </tr>
          </thead>
          <tbody>
            {integrations.length === 0 && (
              <tr>
                <td colSpan={9} className="px-3 py-8 text-center text-sm text-slate-500">
                  No integrations yet.
                </td>
              </tr>
            )}
            {integrations.map((i) => (
              <tr key={i.id} className="border-t">
                <td className={td("font-medium text-slate-900")}>{i.name}</td>
                <td className={td()}>{PROVIDER_LABELS[i.provider]}</td>
                <td className={td()}>{i.purpose === "intake" ? "Intake" : "AI outcome"}</td>
                <td className={td("whitespace-nowrap font-mono text-xs text-slate-600")}>{i.key_prefix}…</td>
                <td className={td("text-slate-600")}>
                  {i.default_source_id ? sourceName.get(i.default_source_id) ?? "—" : "—"}
                </td>
                <td className={td("text-slate-600")}>
                  {i.default_pipeline_kind ? PIPELINE_KIND_LABELS[i.default_pipeline_kind] : "—"}
                </td>
                <td className={td("text-slate-600")}>{i.ai_agent_id ? agentName.get(i.ai_agent_id) ?? "—" : "—"}</td>
                <td className={td("whitespace-nowrap text-slate-600")}>{i.last_used_at ? formatDateTime(i.last_used_at) : "Never"}</td>
                <td className={td()}>
                  <ActiveToggle
                    active={i.active}
                    labels={["Active", "Revoked"]}
                    disabled={pending}
                    onToggle={() => {
                      if (i.active && !confirm(`Revoke the key for "${i.name}"? Requests using it will be refused.`)) return;
                      run(() => setIntegrationActive({ id: i.id, active: !i.active }), {
                        success: i.active ? "Key revoked." : "Key re-enabled.",
                      });
                    }}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {creating && (
        <CreateDialog
          sources={sources}
          agents={agents}
          onClose={() => setCreating(false)}
          onCreated={(r) => {
            setCreating(false);
            setRevealed(r);
          }}
        />
      )}
      {revealed && <KeyDialog revealed={revealed} onClose={() => setRevealed(null)} />}
    </Section>
  );
}

function CreateDialog({
  sources,
  agents,
  onClose,
  onCreated,
}: {
  sources: Opt[];
  agents: Opt[];
  onClose: () => void;
  onCreated: (r: { key: string; name: string }) => void;
}) {
  const [f, setF] = useState({
    name: "",
    provider: "other" as AiProvider,
    purpose: "intake" as "intake" | "ai_outcome",
    default_source_id: "",
    default_pipeline_kind: "",
    ai_agent_id: "",
  });
  const { pending, run } = useAction();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF((v) => ({ ...v, [k]: e.target.value }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    run(
      () =>
        createIntegration({
          ...f,
          default_pipeline_kind: f.default_pipeline_kind as Integration["default_pipeline_kind"] | "",
        }),
      { onDone: (data) => data && onCreated(data) }
    );
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>New integration</DialogTitle>
          <DialogDescription>Creates an API key. You will see the key once, right after this.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2">
            <TextInput value={f.name} onChange={set("name")} placeholder="e.g. Meta lead ads, Rootle caller" required />
          </Field>
          <Field label="Provider">
            <NativeSelect value={f.provider} onChange={set("provider")} options={providerOptions} />
          </Field>
          <Field label="Purpose">
            <NativeSelect value={f.purpose} onChange={set("purpose")} options={PURPOSES} />
          </Field>
          <Field label="Default source" hint="Used when a lead arrives without source_code.">
            <NativeSelect value={f.default_source_id} onChange={set("default_source_id")} placeholder="None" options={sources} />
          </Field>
          <Field label="Default pipeline kind" hint="Used when a lead arrives without pipeline_kind.">
            <NativeSelect
              value={f.default_pipeline_kind}
              onChange={set("default_pipeline_kind")}
              placeholder="None (new car)"
              options={kindOptions}
            />
          </Field>
          <Field label="AI agent" hint="For AI-outcome keys: whose calls these are." className="sm:col-span-2">
            <NativeSelect value={f.ai_agent_id} onChange={set("ai_agent_id")} placeholder="None" options={agents} />
          </Field>
          <DialogFooter className="gap-2 sm:col-span-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={pending || f.name.trim().length < 2}>
              {pending && <Loader2 className="animate-spin" />} Create key
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function KeyDialog({ revealed, onClose }: { revealed: { key: string; name: string }; onClose: () => void }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(revealed.key);
      toast.success("Key copied.");
    } catch {
      toast.error("Could not copy. Select the key and copy it by hand.");
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && confirm("Close? This key won't be shown again.")) onClose();
      }}
    >
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>API key for {revealed.name}</DialogTitle>
          <DialogDescription>Send it in the x-api-key header.</DialogDescription>
        </DialogHeader>
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>This key won&apos;t be shown again.</strong> Copy it now and store it in the provider&apos;s settings. If
            it is lost, revoke it and create a new one.
          </span>
        </div>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 select-all break-all rounded-md border bg-slate-50 px-3 py-2 font-mono text-xs">
            {revealed.key}
          </code>
          <Button type="button" size="sm" variant="outline" onClick={copy}>
            <Copy /> Copy
          </Button>
        </div>
        <DialogFooter>
          <Button size="sm" onClick={onClose}>
            I have copied it
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
