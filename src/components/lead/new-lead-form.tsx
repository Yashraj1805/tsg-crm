"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createLead } from "@/lib/actions/lead-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Opt = { id: string; company_id: string | null; label: string };

const sel = "w-full rounded-lg border bg-white px-2 py-2 text-sm";

export function NewLeadForm({
  fixedCompanyId,
  companies,
  pipelines,
  sources,
  branches,
  models,
}: {
  fixedCompanyId: string | null;
  companies: { id: string; label: string }[];
  pipelines: (Opt & { hasAi: boolean })[];
  sources: Opt[];
  branches: Opt[];
  models: Opt[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [companyId, setCompanyId] = useState(fixedCompanyId ?? "");
  const [f, setF] = useState({
    pipeline_id: "",
    phone: "",
    name: "",
    email: "",
    city: "",
    source_id: "",
    branch_id: "",
    model_id: "",
    registration_no: "",
    temperature: "",
    remarks: "",
    exchange_required: false,
    finance_required: false,
    test_drive_requested: false,
    keep_myself: false,
  });
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));

  const forCompany = <T extends Opt>(list: T[]) => list.filter((o) => o.company_id === companyId || o.company_id === null);
  const companyPipelines = useMemo(() => pipelines.filter((p) => p.company_id === companyId), [pipelines, companyId]);
  const pipeline = companyPipelines.find((p) => p.id === f.pipeline_id);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!companyId || !f.pipeline_id) {
      toast.error("Pick the company and pipeline");
      return;
    }
    start(async () => {
      const r = await createLead({
        ...f,
        company_id: companyId,
        temperature: f.temperature as "" | "hot" | "warm" | "cold",
        exchange_required: f.exchange_required || undefined,
        finance_required: f.finance_required || undefined,
        test_drive_requested: f.test_drive_requested || undefined,
      });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(r.data?.duplicate ? `Added to existing lead ${r.data.lead_no}` : `Created ${r.data?.lead_no}`);
      router.push(`/crm/leads/${r.data?.lead_id}`);
    });
  }

  return (
    <form onSubmit={submit} className="space-y-5 rounded-xl border bg-white p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        {!fixedCompanyId && (
          <div className="space-y-1.5">
            <Label>Company</Label>
            <select className={sel} value={companyId} onChange={(e) => (setCompanyId(e.target.value), set("pipeline_id", ""))}>
              <option value="">Choose…</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="space-y-1.5">
          <Label>Pipeline</Label>
          <select className={sel} value={f.pipeline_id} onChange={(e) => set("pipeline_id", e.target.value)} disabled={!companyId}>
            <option value="">Choose…</option>
            {companyPipelines.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label>Phone *</Label>
          <Input inputMode="tel" placeholder="98100 00001" value={f.phone} onChange={(e) => set("phone", e.target.value)} required />
        </div>
        <div className="space-y-1.5">
          <Label>Name</Label>
          <Input value={f.name} onChange={(e) => set("name", e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label>Email</Label>
          <Input type="email" value={f.email} onChange={(e) => set("email", e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label>City</Label>
          <Input value={f.city} onChange={(e) => set("city", e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label>Source</Label>
          <select className={sel} value={f.source_id} onChange={(e) => set("source_id", e.target.value)}>
            <option value="">—</option>
            {forCompany(sources).map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label>Branch</Label>
          <select className={sel} value={f.branch_id} onChange={(e) => set("branch_id", e.target.value)}>
            <option value="">—</option>
            {forCompany(branches).map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label>Model</Label>
          <select className={sel} value={f.model_id} onChange={(e) => set("model_id", e.target.value)}>
            <option value="">—</option>
            {forCompany(models).map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label>Registration no. (service / insurance)</Label>
          <Input placeholder="DL 3C AB 1234" value={f.registration_no} onChange={(e) => set("registration_no", e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label>Temperature</Label>
          <select className={sel} value={f.temperature} onChange={(e) => set("temperature", e.target.value)}>
            <option value="">Not known yet</option>
            <option value="hot">Hot</option>
            <option value="warm">Warm</option>
            <option value="cold">Cold</option>
          </select>
        </div>
      </div>

      <div className="flex flex-wrap gap-4 text-sm">
        {(
          [
            ["test_drive_requested", "Wants a test drive"],
            ["exchange_required", "Has a car to exchange"],
            ["finance_required", "Needs finance"],
          ] as const
        ).map(([k, label]) => (
          <label key={k} className="flex items-center gap-2">
            <input type="checkbox" checked={f[k]} onChange={(e) => set(k, e.target.checked)} />
            {label}
          </label>
        ))}
      </div>

      <div className="space-y-1.5">
        <Label>Remarks</Label>
        <Textarea rows={3} value={f.remarks} onChange={(e) => set("remarks", e.target.value)} />
      </div>

      <label className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-sm">
        <input type="checkbox" className="mt-0.5" checked={f.keep_myself} onChange={(e) => set("keep_myself", e.target.checked)} />
        <span>
          <span className="font-medium">I&apos;ll handle this lead myself</span>
          <span className="block text-slate-500">
            {pipeline?.hasAi
              ? "Otherwise the pipeline's AI agent calls the customer first and hands over when a person is needed."
              : "Otherwise it goes to the next person in the round-robin."}
          </span>
        </span>
      </label>

      <Button type="submit" disabled={pending}>
        {pending && <Loader2 className="animate-spin" />}
        Create lead
      </Button>
    </form>
  );
}
