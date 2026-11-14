import "server-only";

import type { createAdminClient } from "@/lib/supabase/admin";
import { placeCall } from "@/lib/bolna/client";

type LeadForCall = {
  id: string;
  customer: { full_name: string | null; phone: string; dnd: boolean };
  vehicle: { model: string | null; registration_no: string | null; last_service_date: string | null; next_service_due: string | null } | null;
};

/** "Good Morning/Afternoon/Evening" in IST, for the welcome message's {greeting} — calling_guardrails only allow 9am-8pm anyway. */
function timeGreeting(): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }).format(new Date()));
  if (hour < 12) return "Good Morning";
  if (hour < 17) return "Good Afternoon";
  return "Good Evening";
}

/**
 * Places one real Bolna call for a lead and pushes its follow-up forward so
 * ai_due_leads doesn't re-select it while the call is still in flight — the
 * actual outcome (and the next real next_followup_at) arrives later via
 * /api/webhooks/bolna. If that webhook never arrives, the lead simply
 * becomes due again once this buffer passes, which is an acceptable retry
 * rather than a stuck lead.
 */
export async function dispatchBolnaCall(
  admin: ReturnType<typeof createAdminClient>,
  bolnaAgentId: string,
  lead: LeadForCall
): Promise<{ executionId: string }> {
  if (lead.customer.dnd) throw new Error("This customer is on the do-not-call list.");

  const { execution_id } = await placeCall({
    agentId: bolnaAgentId,
    phone: lead.customer.phone,
    userData: {
      lead_id: lead.id,
      customer_name: lead.customer.full_name,
      vehicle_model: lead.vehicle?.model,
      vehicle_reg_no: lead.vehicle?.registration_no,
      last_service_date: lead.vehicle?.last_service_date,
      next_service_due: lead.vehicle?.next_service_due,
      // Rosy's script branches on this directly rather than inferring it
      // from whether other fields were seeded — gpt-4.1-mini was unreliable
      // at that inference and kept opening the CSAT ("how was your
      // experience?") branch for leads with no completed service.
      service_history: lead.vehicle?.last_service_date ? "has_history" : "no_service_yet",
      greeting: timeGreeting(),
    },
  });

  const { error } = await admin
    .from("leads")
    .update({ next_followup_at: new Date(Date.now() + 20 * 60 * 1000).toISOString() })
    .eq("id", lead.id);
  if (error) throw error;

  return { executionId: execution_id };
}
