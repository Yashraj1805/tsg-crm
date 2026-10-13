"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteKnowledgeItem, saveKnowledgeItem } from "@/lib/actions/ai-actions";
import { formatDate, formatINR } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export type KnowledgeRow = {
  id: string;
  kind: string;
  title: string;
  body: string;
  model_id: string | null;
  data: { ex_showroom?: number; on_road?: number };
  valid_until: string | null;
  active: boolean;
};

const KINDS: { value: string; label: string; hint: string }[] = [
  { value: "price", label: "Prices", hint: "Per model; the AI quotes these numbers only." },
  { value: "offer", label: "Offers", hint: "Current schemes. Set an end date so stale offers stop." },
  { value: "finance", label: "Finance", hint: "Bank tie-ups, EMI schemes, documents needed." },
  { value: "service", label: "Service", hint: "Packages, pickup & drop, timings." },
  { value: "insurance", label: "Insurance", hint: "Partners, renewal process." },
  { value: "faq", label: "FAQs", hint: "Addresses, timings, delivery process." },
  { value: "guardrail", label: "Never say", hint: "What the AI must never promise." },
  { value: "script", label: "Call scripts", hint: "Openings and questions for AI callers." },
];

type Form = {
  id?: string;
  kind: string;
  title: string;
  body: string;
  model_id: string;
  ex_showroom: string;
  on_road: string;
  valid_until: string;
  active: boolean;
};

const blank: Form = { kind: "faq", title: "", body: "", model_id: "", ex_showroom: "", on_road: "", valid_until: "", active: true };
const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(/[^0-9]/g, "")));

export function KnowledgeManager({ items, models }: { items: KnowledgeRow[]; models: { id: string; label: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [form, setForm] = useState<Form | null>(null);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const today = new Date().toISOString().slice(0, 10);

  function edit(i: KnowledgeRow) {
    setForm({
      id: i.id,
      kind: i.kind,
      title: i.title,
      body: i.body,
      model_id: i.model_id ?? "",
      ex_showroom: i.data.ex_showroom?.toString() ?? "",
      on_road: i.data.on_road?.toString() ?? "",
      valid_until: i.valid_until ?? "",
      active: i.active,
    });
  }

  function save() {
    if (!form) return;
    start(async () => {
      const r = await saveKnowledgeItem({
        id: form.id,
        kind: form.kind as "faq",
        title: form.title,
        body: form.body,
        model_id: form.model_id || null,
        ex_showroom: num(form.ex_showroom),
        on_road: num(form.on_road),
        valid_until: form.valid_until || null,
        active: form.active,
      });
      if (!r.ok) return void toast.error(r.error);
      toast.success("Saved");
      setForm(null);
      router.refresh();
    });
  }

  function remove(id: string) {
    if (!confirm("Delete this item?")) return;
    start(async () => {
      const r = await deleteKnowledgeItem(id);
      if (!r.ok) toast.error(r.error);
      else router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {form ? (
        <div className="space-y-3 rounded-xl border bg-white p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <select className="rounded-lg border bg-white px-2 py-2 text-sm" value={form.kind} onChange={(e) => set("kind", e.target.value)}>
              {KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
            <Input placeholder="Title" value={form.title} onChange={(e) => set("title", e.target.value)} />
          </div>
          {form.kind === "price" && (
            <div className="grid gap-3 sm:grid-cols-3">
              <select className="rounded-lg border bg-white px-2 py-2 text-sm" value={form.model_id} onChange={(e) => set("model_id", e.target.value)}>
                <option value="">Model…</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
              <Input placeholder="Ex-showroom from (₹)" inputMode="numeric" value={form.ex_showroom} onChange={(e) => set("ex_showroom", e.target.value)} />
              <Input placeholder="On-road from (₹)" inputMode="numeric" value={form.on_road} onChange={(e) => set("on_road", e.target.value)} />
            </div>
          )}
          <Textarea rows={3} placeholder="What the AI may say" value={form.body} onChange={(e) => set("body", e.target.value)} />
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <label className="flex items-center gap-2">
              Valid until
              <input type="date" className="rounded-lg border px-2 py-1" value={form.valid_until} onChange={(e) => set("valid_until", e.target.value)} />
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.active} onChange={(e) => set("active", e.target.checked)} /> Active
            </label>
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={save} disabled={pending}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setForm(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button size="sm" onClick={() => setForm(blank)}>
          <Plus /> Add an item
        </Button>
      )}

      {KINDS.map((k) => {
        const rows = items.filter((i) => i.kind === k.value);
        return (
          <section key={k.value} className="rounded-xl border bg-white">
            <div className="border-b px-4 py-3">
              <h2 className="text-sm font-semibold">{k.label}</h2>
              <p className="text-xs text-slate-500">{k.hint}</p>
            </div>
            {rows.length === 0 ? (
              <p className="px-4 py-3 text-sm text-slate-400">Nothing yet.</p>
            ) : (
              <ul className="divide-y">
                {rows.map((i) => {
                  const expired = i.valid_until && i.valid_until < today;
                  return (
                    <li key={i.id} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                      <div className="min-w-0">
                        <div className="font-medium">
                          {i.title}
                          {!i.active && <span className="ml-2 text-xs text-slate-400">(off)</span>}
                          {expired && <span className="ml-2 text-xs text-red-600">expired {formatDate(i.valid_until)}</span>}
                        </div>
                        {(i.data.ex_showroom || i.data.on_road) && (
                          <div className="text-xs text-slate-600">
                            {i.data.ex_showroom ? `Ex-showroom ${formatINR(i.data.ex_showroom)}` : ""}
                            {i.data.on_road ? ` · On-road ${formatINR(i.data.on_road)}` : ""}
                          </div>
                        )}
                        <p className="whitespace-pre-wrap text-slate-600">{i.body}</p>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => edit(i)} aria-label="Edit">
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => remove(i.id)} aria-label="Delete">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
