"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Play } from "lucide-react";
import { toast } from "sonner";
import { runAiRoundNow, updateAiSettings } from "@/lib/actions/ai-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export type AiSettings = {
  company_id: string;
  autopilot_enabled: boolean;
  calling_start: string;
  calling_end: string;
  round_size: number;
  ai_may_close_junk: boolean;
  ai_may_close_lost: boolean;
  handoff_sla_minutes: number;
  call_disclosure: string;
  stale_lead_days: number;
  service_due_days_before: number;
  insurance_renewal_days_before: number;
  anniversary_template: string | null;
  whatsapp_opening_template: string | null;
  whatsapp_nudge_template: string | null;
  whatsapp_nudge_after_hours: number;
  whatsapp_final_template: string | null;
  whatsapp_final_after_hours: number;
};

function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex items-start justify-between gap-3 text-sm">
      <span>
        <span className="text-slate-800">{label}</span>
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
      <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => onChange(e.target.checked)} disabled={disabled} />
    </label>
  );
}

/** One company's autopilot: on/off, calling hours, what the AI may decide alone. */
export function AutopilotCard({
  company,
  settings,
  inWindow,
  canEdit,
  canRun,
}: {
  company: string;
  settings: AiSettings;
  inWindow: boolean;
  canEdit: boolean;
  canRun: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [f, setF] = useState({ ...settings, calling_start: settings.calling_start.slice(0, 5), calling_end: settings.calling_end.slice(0, 5) });
  const [ignoreWindow, setIgnoreWindow] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const dirty = JSON.stringify(f) !== JSON.stringify({ ...settings, calling_start: settings.calling_start.slice(0, 5), calling_end: settings.calling_end.slice(0, 5) });

  function save() {
    start(async () => {
      const { company_id, ...rest } = f;
      const r = await updateAiSettings(company_id, rest);
      if (!r.ok) toast.error(r.error);
      else {
        toast.success("Saved");
        router.refresh();
      }
    });
  }

  function run() {
    start(async () => {
      const r = await runAiRoundNow({ companyId: settings.company_id, ignoreWindow });
      if (!r.ok) return void toast.error(r.error);
      const d = r.data!;
      if (d.skipped) toast.message(`${d.company}: ${d.skipped}`);
      else toast.success(`${d.company}: ${d.called} AI calls · ${d.handoffs} handed to people · ${d.closed} closed`);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4 rounded-xl border bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">{company}</h2>
          <p className="text-xs text-slate-500">
            {f.autopilot_enabled ? "Autopilot on" : "Autopilot off"} · {inWindow ? "inside" : "outside"} calling hours now
          </p>
        </div>
        <span className={`chip ${f.autopilot_enabled ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-slate-100 text-slate-600 ring-slate-200"}`}>
          {f.autopilot_enabled ? "ON" : "OFF"}
        </span>
      </div>

      <Toggle label="Autopilot" hint="The CRM runs AI call rounds by itself every few minutes." checked={f.autopilot_enabled} onChange={(v) => set("autopilot_enabled", v)} disabled={!canEdit} />

      <div className="grid grid-cols-3 gap-2 text-sm">
        <label className="space-y-1">
          <span className="text-xs text-slate-500">Calls from</span>
          <Input type="time" min="09:00" max="21:00" value={f.calling_start} onChange={(e) => set("calling_start", e.target.value)} disabled={!canEdit} />
        </label>
        <label className="space-y-1">
          <span className="text-xs text-slate-500">until</span>
          <Input type="time" min="09:00" max="21:00" value={f.calling_end} onChange={(e) => set("calling_end", e.target.value)} disabled={!canEdit} />
        </label>
        <label className="space-y-1">
          <span className="text-xs text-slate-500">Per round</span>
          <Input type="number" min={1} max={1000} value={f.round_size} onChange={(e) => set("round_size", Number(e.target.value))} disabled={!canEdit} />
        </label>
      </div>

      <div className="space-y-3 border-t pt-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">The AI may, without a person</div>
        <Toggle label="Close junk" hint="Wrong numbers, spam, do-not-call requests." checked={f.ai_may_close_junk} onChange={(v) => set("ai_may_close_junk", v)} disabled={!canEdit} />
        <Toggle
          label="Close as lost"
          hint="Off: a person confirms before a buyer is written off."
          checked={f.ai_may_close_lost}
          onChange={(v) => set("ai_may_close_lost", v)}
          disabled={!canEdit}
        />
        <p className="text-xs text-slate-500">Never: offer discounts, promise delivery dates, handle complaints. Those always go to a person.</p>
      </div>

      <label className="block space-y-1 text-sm">
        <span className="text-xs text-slate-500">A person responds to a handoff within (minutes)</span>
        <Input type="number" min={1} value={f.handoff_sla_minutes} onChange={(e) => set("handoff_sla_minutes", Number(e.target.value))} disabled={!canEdit} />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="text-xs text-slate-500">Said at the start of every AI call</span>
        <Textarea rows={2} value={f.call_disclosure} onChange={(e) => set("call_disclosure", e.target.value)} disabled={!canEdit} />
      </label>

      <div className="space-y-3 border-t pt-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Proactive automations (daily)</div>
        <div className="grid grid-cols-3 gap-2 text-sm">
          <label className="space-y-1">
            <span className="text-xs text-slate-500">Nudge after (days quiet)</span>
            <Input type="number" min={1} value={f.stale_lead_days} onChange={(e) => set("stale_lead_days", Number(e.target.value))} disabled={!canEdit} />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-slate-500">Service due, days before</span>
            <Input type="number" min={1} value={f.service_due_days_before} onChange={(e) => set("service_due_days_before", Number(e.target.value))} disabled={!canEdit} />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-slate-500">Insurance, days before</span>
            <Input type="number" min={1} value={f.insurance_renewal_days_before} onChange={(e) => set("insurance_renewal_days_before", Number(e.target.value))} disabled={!canEdit} />
          </label>
        </div>
        <label className="block space-y-1 text-sm">
          <span className="text-xs text-slate-500">Anniversary WhatsApp template (blank = off)</span>
          <Input
            value={f.anniversary_template ?? ""}
            onChange={(e) => set("anniversary_template", e.target.value || null)}
            placeholder="e.g. purchase_anniversary"
            disabled={!canEdit}
          />
        </label>
      </div>

      <div className="space-y-3 border-t pt-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          AI WhatsApp outreach (new AI-handled leads don&apos;t message first)
        </div>
        <label className="block space-y-1 text-sm">
          <span className="text-xs text-slate-500">Opening template (blank = off)</span>
          <Input
            value={f.whatsapp_opening_template ?? ""}
            onChange={(e) => set("whatsapp_opening_template", e.target.value || null)}
            placeholder="e.g. acr_lead_followup"
            disabled={!canEdit}
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="text-xs text-slate-500">Nudge template (blank = off)</span>
            <Input
              value={f.whatsapp_nudge_template ?? ""}
              onChange={(e) => set("whatsapp_nudge_template", e.target.value || null)}
              placeholder="e.g. acr_lead_followup_nudge"
              disabled={!canEdit}
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-slate-500">Nudge after (hours)</span>
            <Input type="number" min={1} value={f.whatsapp_nudge_after_hours} onChange={(e) => set("whatsapp_nudge_after_hours", Number(e.target.value))} disabled={!canEdit} />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="text-xs text-slate-500">Final attempt template (blank = off)</span>
            <Input
              value={f.whatsapp_final_template ?? ""}
              onChange={(e) => set("whatsapp_final_template", e.target.value || null)}
              placeholder="e.g. acr_lead_followup_final"
              disabled={!canEdit}
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-slate-500">Final after (hours)</span>
            <Input type="number" min={1} value={f.whatsapp_final_after_hours} onChange={(e) => set("whatsapp_final_after_hours", Number(e.target.value))} disabled={!canEdit} />
          </label>
        </div>
        <p className="text-xs text-slate-500">
          No reply after the final attempt hands the lead to a person. If nudge or final is left blank, the sequence
          simply stops after the last step that is configured — set all three to make sure unanswered leads always
          reach a person.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t pt-3">
        {canEdit && (
          <Button size="sm" onClick={save} disabled={!dirty || pending}>
            Save
          </Button>
        )}
        {canRun && (
          <>
            <Button size="sm" variant="secondary" onClick={run} disabled={pending}>
              <Play /> Run an AI round now
            </Button>
            {!inWindow && (
              <label className="flex items-center gap-1.5 text-xs text-slate-500">
                <input type="checkbox" checked={ignoreWindow} onChange={(e) => setIgnoreWindow(e.target.checked)} />
                ignore calling hours (demo)
              </label>
            )}
          </>
        )}
      </div>
    </div>
  );
}
