"use client";

import { useTransition } from "react";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { completeDemoFollowUp } from "@/lib/actions/demo-sales-actions";

export function DemoFollowUpDoneButton({ dealId, taskId, title }: { dealId: string; taskId: string; title: string }) {
  const [pending, start] = useTransition();

  return (
    <Button type="button" size="sm" variant="outline" disabled={pending} aria-label={`Complete ${title}`}
      onClick={() => start(async () => {
        const result = await completeDemoFollowUp(dealId, taskId);
        if (!result.ok) toast.error(result.error);
        else toast.success("Follow-up completed");
      })}>
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
      Complete
    </Button>
  );
}
