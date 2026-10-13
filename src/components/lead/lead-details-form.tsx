"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateLeadDetails } from "@/lib/actions/lead-actions";
import type { Temperature } from "@/lib/types/crm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Details = {
  interest_model_id: string | null;
  interest_variant: string | null;
  budget: number | null;
  exchange_required: boolean | null;
  finance_required: boolean | null;
  insurance_required: boolean | null;
  test_drive_requested: boolean | null;
  purchase_timeline: string | null;
  temperature: Temperature | null;
  branch_id: string | null;
  remarks: string | null;
};

const FLAGS: { key: keyof Details; label: string }[] = [
  { key: "test_drive_requested", label: "Test drive" },
  { key: "exchange_required", label: "Exchange" },
  { key: "finance_required", label: "Finance" },
  { key: "insurance_required", label: "Insurance" },
];

/** Yes / No / unknown -- unknown matters: the AI hasn't asked yet. */
function TriState({ value, onChange, label }: { value: boolean | null; onChange: (v: boolean | null) => void; label: string }) {
  return (
    <label className="flex items-center justify-between gap-2 text-sm">
      <span className="text-slate-600">{label}</span>
      <select
        value={value === null ? "" : value ? "yes" : "no"}
        onChange={(e) => onChange(e.target.value === "" ? null : e.target.value === "yes")}
        className="rounded-md border bg-white px-1.5 py-1 text-sm"
      >
        <option value="">—</option>
        <option value="yes">Yes</option>
        <option value="no">No</option>
      </select>
    </label>
  );
}

export function LeadDetailsForm({
  leadId,
  initial,
  models,
  branches,
}: {
  leadId: string;
  initial: Details;
  models: { id: string; label: string }[];
  branches: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [d, setD] = useState<Details>(initial);
  const set = <K extends keyof Details>(k: K, v: Details[K]) => setD((x) => ({ ...x, [k]: v }));
  const dirty = JSON.stringify(d) !== JSON.stringify(initial);

  function save() {
    start(async () => {
      const r = await updateLeadDetails(leadId, d);
      if (!r.ok) toast.error(r.error);
      else {
        toast.success("Saved");
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-3 rounded-xl border bg-white p-4">
      <h2 className="text-sm font-semibold">Requirement</h2>
      {models.length > 0 && (
        <select
          value={d.interest_model_id ?? ""}
          onChange={(e) => set("interest_model_id", e.target.value || null)}
          className="w-full rounded-lg border bg-white px-2 py-1.5 text-sm"
          aria-label="Model"
        >
          <option value="">Model…</option>
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Input placeholder="Variant" value={d.interest_variant ?? ""} onChange={(e) => set("interest_variant", e.target.value || null)} />
        <Input
          placeholder="Budget (₹)"
          inputMode="numeric"
          value={d.budget ?? ""}
          onChange={(e) => {
            const n = Number(e.target.value.replace(/[^0-9]/g, ""));
            set("budget", e.target.value === "" ? null : n);
          }}
        />
      </div>
      <Input placeholder="Buying when?" value={d.purchase_timeline ?? ""} onChange={(e) => set("purchase_timeline", e.target.value || null)} />
      <div className="grid grid-cols-2 gap-x-4 gap-y-2">
        {FLAGS.map((f) => (
          <TriState key={f.key} label={f.label} value={d[f.key] as boolean | null} onChange={(v) => set(f.key, v as never)} />
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <select
          value={d.temperature ?? ""}
          onChange={(e) => set("temperature", (e.target.value || null) as Temperature | null)}
          className="rounded-lg border bg-white px-2 py-1.5 text-sm"
          aria-label="Temperature"
        >
          <option value="">Temperature…</option>
          <option value="hot">Hot</option>
          <option value="warm">Warm</option>
          <option value="cold">Cold</option>
        </select>
        <select
          value={d.branch_id ?? ""}
          onChange={(e) => set("branch_id", e.target.value || null)}
          className="rounded-lg border bg-white px-2 py-1.5 text-sm"
          aria-label="Branch"
        >
          <option value="">Branch…</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </select>
      </div>
      <Textarea placeholder="Remarks" rows={2} value={d.remarks ?? ""} onChange={(e) => set("remarks", e.target.value || null)} />
      <Button size="sm" onClick={save} disabled={!dirty || pending}>
        Save
      </Button>
    </div>
  );
}
