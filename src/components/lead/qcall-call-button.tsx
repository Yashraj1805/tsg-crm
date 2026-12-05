"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, PhoneCall } from "lucide-react";
import { toast } from "sonner";
import { canCallLeadViaQcall, callLeadNowViaQcall } from "@/lib/actions/qcall-actions";
import { Button } from "@/components/ui/button";

/**
 * Places one real AI call via QCall right now. Hidden entirely unless this
 * lead's AI agent (or its pipeline's default) is actually a connected QCall
 * agent -- most leads simply won't show this button.
 */
export function QcallCallButton({ leadId }: { leadId: string }) {
  const router = useRouter();
  const [visible, setVisible] = useState(false);
  const [checked, setChecked] = useState(false);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    canCallLeadViaQcall(leadId).then((v) => {
      setVisible(v);
      setChecked(true);
    });
  }, [leadId]);

  if (!checked || !visible) return null;

  async function call() {
    if (!confirm("This places a real AI phone call to this customer right now. Continue?")) return;
    setPending(true);
    const r = await callLeadNowViaQcall(leadId);
    setPending(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success("Call placed — the outcome will appear on the timeline once it ends.");
    router.refresh();
  }

  return (
    <Button type="button" variant="outline" size="sm" className="inline-flex items-center gap-1.5 text-sky-700 hover:bg-sky-50" disabled={pending} onClick={call}>
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <PhoneCall className="h-4 w-4" />} Call now (AI)
    </Button>
  );
}
