import "server-only";

import type { createAdminClient } from "@/lib/supabase/admin";
import { placeCall } from "@/lib/qcall/client";

type LeadForCall = {
  id: string;
  customer: { full_name: string | null; phone: string; dnd: boolean };
};

/**
 * Places one real QCall call for a lead and pushes its follow-up forward,
 * same shape as dispatchBolnaCall (see src/lib/bolna/dispatch.ts) -- the
 * real outcome isn't known yet when this returns; it arrives later at
 * /api/webhooks/qcall, matched by phone number rather than a call id
 * (QCall's API returns none; see src/lib/qcall/client.ts).
 */
export async function dispatchQcallCall(
  admin: ReturnType<typeof createAdminClient>,
  qcall: { assistantId: string; dialerId: string },
  lead: LeadForCall
): Promise<void> {
  if (lead.customer.dnd) throw new Error("This customer is on the do-not-call list.");

  await placeCall({
    assistantId: qcall.assistantId,
    dialerId: qcall.dialerId,
    phone: lead.customer.phone,
    fullName: lead.customer.full_name,
    description: `CRM lead ${lead.id}`,
  });

  const { error } = await admin
    .from("leads")
    .update({ next_followup_at: new Date(Date.now() + 20 * 60 * 1000).toISOString() })
    .eq("id", lead.id);
  if (error) throw error;
}
