"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { moveStage } from "@/lib/actions/lead-actions";
import { CATEGORY_STYLES } from "@/lib/constants";
import type { StageCategory } from "@/lib/types/crm";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

type S = { id: string; name: string; category: StageCategory; reasons: { id: string; label: string }[] };

/** Pick the next stage (and why). Closing as lost or junk asks for a reason. */
export function StageControl({ leadId, currentStageId, stages }: { leadId: string; currentStageId: string; stages: S[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [target, setTarget] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const chosen = stages.find((s) => s.id === target);
  const needsReason = chosen && (chosen.category === "lost" || chosen.category === "junk") && chosen.reasons.length > 0;

  function save() {
    if (!chosen) return;
    if (needsReason && !reason) {
      toast.error("Pick a reason");
      return;
    }
    start(async () => {
      const r = await moveStage({ leadId, stageId: chosen.id, reasonId: reason || null, note });
      if (!r.ok) toast.error(r.error);
      else {
        toast.success(`Moved to ${chosen.name}`);
        setTarget(null);
        setReason("");
        setNote("");
        router.refresh();
      }
    });
  }

  return (
    <div className="rounded-xl border bg-white p-4">
      <h2 className="mb-3 text-sm font-semibold">Stage</h2>
      <div className="flex flex-wrap gap-1.5">
        {stages.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setTarget(s.id === currentStageId ? null : s.id)}
            className={cn(
              "chip cursor-pointer",
              s.id === currentStageId
                ? "bg-primary text-primary-foreground ring-primary"
                : s.id === target
                  ? cn(CATEGORY_STYLES[s.category], "ring-2")
                  : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"
            )}
          >
            {s.name}
          </button>
        ))}
      </div>
      {chosen && (
        <div className="mt-3 space-y-2">
          {chosen.reasons.length > 0 && (
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-lg border bg-white px-2 py-1.5 text-sm"
            >
              <option value="">{needsReason ? "Reason (required)…" : "Reason (optional)…"}</option>
              {chosen.reasons.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          )}
          <Textarea placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
          <div className="flex gap-2">
            <Button size="sm" onClick={save} disabled={pending}>
              Move to {chosen.name}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setTarget(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
