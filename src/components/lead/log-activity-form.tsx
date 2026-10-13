"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { logActivity } from "@/lib/actions/lead-actions";
import { CALL_OUTCOMES } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const KINDS = [
  { value: "call", label: "Call" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "visit", label: "Visit" },
  { value: "test_drive", label: "Test drive" },
  { value: "note", label: "Note" },
] as const;

const QUICK_FOLLOWUPS = [
  { label: "2 h", minutes: 120 },
  { label: "Tomorrow", minutes: 60 * 24 },
  { label: "3 days", minutes: 60 * 24 * 3 },
  { label: "1 week", minutes: 60 * 24 * 7 },
];

function toLocalInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Log what happened and when to follow up, in one go. */
export function LogActivityForm({ leadId }: { leadId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<(typeof KINDS)[number]["value"]>("call");
  const [outcome, setOutcome] = useState("");
  const [body, setBody] = useState("");
  const [followup, setFollowup] = useState("");
  const [temperature, setTemperature] = useState("");

  function submit() {
    if (!body.trim() && !outcome) {
      toast.error("Add an outcome or a note");
      return;
    }
    start(async () => {
      const r = await logActivity({
        leadId,
        kind,
        outcome: kind === "call" ? outcome : undefined,
        body,
        nextFollowupAt: followup ? new Date(followup).toISOString() : "",
        temperature: temperature as "" | "hot" | "warm" | "cold",
      });
      if (!r.ok) toast.error(r.error);
      else {
        toast.success("Logged");
        setOutcome("");
        setBody("");
        setFollowup("");
        setTemperature("");
        router.refresh();
      }
    });
  }

  return (
    <div className="rounded-xl border bg-white p-4">
      <div className="mb-3 flex flex-wrap gap-1.5">
        {KINDS.map((k) => (
          <button
            key={k.value}
            type="button"
            onClick={() => setKind(k.value)}
            className={`chip cursor-pointer ${kind === k.value ? "bg-primary text-primary-foreground ring-primary" : "bg-white text-slate-600 ring-slate-200"}`}
          >
            {k.label}
          </button>
        ))}
      </div>
      {kind === "call" && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {CALL_OUTCOMES.map((o) => (
            <button
              key={o}
              type="button"
              onClick={() => setOutcome(outcome === o ? "" : o)}
              className={`chip cursor-pointer ${outcome === o ? "bg-slate-800 text-white ring-slate-800" : "bg-slate-50 text-slate-600 ring-slate-200"}`}
            >
              {o}
            </button>
          ))}
        </div>
      )}
      <Textarea placeholder="What happened?" value={body} onChange={(e) => setBody(e.target.value)} rows={3} />
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-500">Follow up</span>
        {QUICK_FOLLOWUPS.map((q) => (
          <button
            key={q.label}
            type="button"
            className="chip cursor-pointer bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"
            onClick={() => setFollowup(toLocalInput(new Date(Date.now() + q.minutes * 60000)))}
          >
            {q.label}
          </button>
        ))}
        <input
          type="datetime-local"
          value={followup}
          onChange={(e) => setFollowup(e.target.value)}
          className="rounded-lg border px-2 py-1 text-sm"
        />
        <select
          value={temperature}
          onChange={(e) => setTemperature(e.target.value)}
          className="rounded-lg border bg-white px-2 py-1 text-sm"
          aria-label="Temperature"
        >
          <option value="">Temperature…</option>
          <option value="hot">Hot</option>
          <option value="warm">Warm</option>
          <option value="cold">Cold</option>
        </select>
        <Button size="sm" className="ml-auto" onClick={submit} disabled={pending}>
          Log
        </Button>
      </div>
    </div>
  );
}
