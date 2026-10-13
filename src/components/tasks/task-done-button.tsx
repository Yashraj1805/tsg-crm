"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { completeTask } from "@/lib/actions/lead-actions";

export function TaskDoneButton({ taskId }: { taskId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      className="h-8 px-3"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await completeTask(taskId);
          if (!res.ok) {
            toast.error(res.error);
            return;
          }
          toast.success("Task done.");
          router.refresh();
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" /> : <Check />}
      Done
    </Button>
  );
}
