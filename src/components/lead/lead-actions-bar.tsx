"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bot, Hand, Loader2, UserPlus, Zap } from "lucide-react";
import { toast } from "sonner";
import { assignLead, releaseToAi, simulateAiCall, takeOver } from "@/lib/actions/lead-actions";
import { SIMULATABLE_CODES, SIMULATOR_LABELS } from "@/lib/ai-simulator";
import type { ActionResult, ActorType } from "@/lib/types/crm";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function LeadActionsBar({
  leadId,
  handler,
  isOpen,
  isMine,
  pipelineHasAi,
  canAssign,
  teammates,
  demo,
}: {
  leadId: string;
  handler: ActorType;
  isOpen: boolean;
  isMine: boolean;
  pipelineHasAi: boolean;
  canAssign: boolean;
  teammates: { id: string; name: string }[];
  demo: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [assignee, setAssignee] = useState("");

  function run(fn: () => Promise<ActionResult<unknown>>, okMsg: string) {
    start(async () => {
      const r = await fn();
      if (!r.ok) toast.error(r.error);
      else {
        toast.success(okMsg);
        router.refresh();
      }
    });
  }

  if (!isOpen) return null;

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {pending && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}

      {(handler !== "human" || !isMine) && (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => takeOver(leadId), "You own this lead now")}>
          <Hand /> Take over
        </Button>
      )}

      {handler === "human" && pipelineHasAi && (
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => run(() => releaseToAi(leadId), "Handed back to the AI")}
          title="The AI keeps following up; it hands the lead back when a person is needed."
        >
          <Bot /> Release to AI
        </Button>
      )}

      {canAssign && (
        <div className="flex items-center gap-1">
          <select
            className="rounded-lg border bg-white px-2 py-1.5 text-sm"
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
            aria-label="Assign to"
          >
            <option value="">Assign to…</option>
            {teammates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            variant="outline"
            disabled={!assignee || pending}
            onClick={() => run(() => assignLead(leadId, assignee), "Assigned")}
          >
            <UserPlus />
          </Button>
        </div>
      )}

      {demo && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="secondary" disabled={pending}>
              <Zap /> Simulate AI call
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Demo: result of the AI&apos;s call</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {SIMULATABLE_CODES.map((code) => (
              <DropdownMenuItem
                key={code}
                onSelect={() =>
                  start(async () => {
                    const r = await simulateAiCall(leadId, code);
                    if (!r.ok) toast.error(r.error);
                    else {
                      toast.success(
                        `${SIMULATOR_LABELS[code]} → ${r.data?.stage ?? "no change"}${r.data?.handoff ? " · handed to a person" : ""}`
                      );
                      router.refresh();
                    }
                  })
                }
              >
                {SIMULATOR_LABELS[code]}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
