import "server-only";

import type { createAdminClient } from "@/lib/supabase/admin";
import { placeCall } from "@/lib/bolna/client";

type LeadForCall = {
  id: string;
  customer: { full_name: string | null; phone: string; dnd: boolean };
  vehicle: { model: string | null; registration_no: string | null; last_service_date: string | null; next_service_due: string | null } | null;
};

/** "Good Morning/Afternoon/Evening" in IST, for the welcome line — calling_guardrails only allow 9am-8pm anyway. */
function timeGreeting(): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }).format(new Date()));
  if (hour < 12) return "Good Morning";
  if (hour < 17) return "Good Afternoon";
  return "Good Evening";
}

/**
 * Has Rosy already called this lead before? Drives both the welcome line
 * and the script's Section 2 routing. Computed from real call history
 * rather than left for the model to infer from the conversation — the same
 * lesson as service_history: gpt-4.1-mini is unreliable at inferring a
 * routing fact, but reliable at using one it's just handed.
 */
async function lastCallOutcome(admin: ReturnType<typeof createAdminClient>, leadId: string): Promise<string | null> {
  const { data } = await admin
    .from("activities")
    .select("outcome")
    .eq("lead_id", leadId)
    .eq("kind", "call")
    .eq("direction", "outbound")
    .order("occurred_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.outcome ?? null;
}

async function enquiryContext(admin: ReturnType<typeof createAdminClient>, leadId: string) {
  const [lead, enquiry] = await Promise.all([
    admin.from("leads").select("company_id, source_id, created_at").eq("id", leadId).maybeSingle(),
    admin.from("activities").select("occurred_at, meta").eq("lead_id", leadId)
      .eq("kind", "enquiry").eq("direction", "inbound")
      .order("occurred_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle(),
  ]);

  // A repeat enquiry can come from another channel. Keep the source and time from the same record.
  const sourceId = enquiry.data ? enquiry.data.meta?.source_id : lead.data?.source_id;
  if (lead.error || enquiry.error || !lead.data || typeof sourceId !== "string") {
    return { enquiry_context_available: "no" };
  }

  const { data: source } = await admin.from("lead_sources").select("name, channel")
    .eq("company_id", lead.data.company_id).eq("id", sourceId).maybeSingle();
  // An import or outbound campaign is not evidence that the customer made an enquiry.
  if (!source?.name || source.channel === "import") return { enquiry_context_available: "no" };

  const recordedAt = new Date(enquiry.data?.occurred_at ?? lead.data.created_at);
  const hasTime = Number.isFinite(recordedAt.getTime());
  const format = (locale: string) => new Intl.DateTimeFormat(locale, {
    timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true,
  }).format(recordedAt);

  return {
    enquiry_context_available: "yes",
    enquiry_source: source.name,
    // These timestamps describe when the CRM recorded the enquiry or created the lead.
    enquiry_recorded_at_hi: hasTime ? format("hi-IN") : undefined,
    enquiry_recorded_at_en: hasTime ? format("en-IN") : undefined,
  };
}

/**
 * Section 3's opening line, pre-rendered in both languages from the same
 * service_history fact — the model's job becomes picking which one matches
 * the active language, not choosing between the CSAT/Enquiry content
 * itself. That content choice is exactly what went wrong on a real test
 * call: with service_history sent as "no_service_yet", the model still
 * opened with the CSAT line. Handing over the finished line removes that
 * decision rather than asking the model to get it right every time.
 */
function buildServiceOpeningLineHi(hasHistory: boolean, vehicleModel: string | null): string {
  if (hasHistory) {
    return vehicleModel
      ? `मैं आपकी recent ${vehicleModel} की सर्विस के बारे में quick follow-up के लिए call कर रही हूँ।`
      : `मैं आपकी recent सर्विस के बारे में quick follow-up के लिए call कर रही हूँ।`;
  }
  return `मैं Autocar Repair से service follow-up के लिए call कर रही हूँ।`;
}

function buildServiceOpeningLineEn(hasHistory: boolean, vehicleModel: string | null): string {
  if (hasHistory) {
    return vehicleModel
      ? `I'm calling for a quick follow-up on your recent service for your ${vehicleModel}.`
      : `I'm calling for a quick follow-up on your recent service.`;
  }
  return `I'm calling from Autocar Repair for a service follow-up.`;
}

/**
 * The welcome message is delivered automatically before the script's first
 * section ever runs, so a first-call vs. repeat-call distinction there has
 * to be baked in server-side — the agent's welcome message template is set
 * to the literal "{welcome_line}" rather than its own Hindi text.
 */
function buildWelcomeLine(isFollowup: boolean, hasHistory: boolean, customerName: string | null): string {
  const greeting = timeGreeting();
  const name = customerName ? `${customerName} जी, ` : "";
  if (isFollowup) {
    return `${greeting}, ${name}मैं रोज़ी फिर से बोल रही हूं Autocar Repair से।`;
  }
  if (!hasHistory && customerName) {
    return `${greeting}, मैं रोज़ी बोल रही हूं Autocar Repair से। क्या मेरी बात ${customerName} जी से हो रही है?`;
  }
  return `${greeting}, ${name}मैं रोज़ी बोल रही हूं Autocar Repair से। क्या मैं आपसे दो मिनट बात कर सकती हूं?`;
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

  const [lastOutcome, enquiry] = await Promise.all([
    lastCallOutcome(admin, lead.id),
    enquiryContext(admin, lead.id),
  ]);
  const isFollowup = lastOutcome != null;
  const hasHistory = Boolean(lead.vehicle?.last_service_date);
  const vehicleModel = lead.vehicle?.model ?? null;

  const { execution_id } = await placeCall({
    agentId: bolnaAgentId,
    phone: lead.customer.phone,
    userData: {
      lead_id: lead.id,
      customer_name: lead.customer.full_name,
      ...enquiry,
      vehicle_model: lead.vehicle?.model,
      vehicle_reg_no: lead.vehicle?.registration_no,
      last_service_date: lead.vehicle?.last_service_date,
      next_service_due: lead.vehicle?.next_service_due,
      // Rosy's script branches on this directly rather than inferring it
      // from whether other fields were seeded — gpt-4.1-mini was unreliable
      // at that inference and kept opening the CSAT ("how was your
      // experience?") branch for leads with no completed service.
      service_history: hasHistory ? "has_history" : "no_service_yet",
      // Same reasoning: whether this is a repeat call, and what happened
      // last time, are facts the CRM already knows — handing them over
      // beats asking the model to infer "haven't we spoken before?" from
      // the conversation itself.
      call_stage: isFollowup ? "followup" : "first",
      last_outcome: isFollowup ? lastOutcome : undefined,
      welcome_line: buildWelcomeLine(isFollowup, hasHistory, lead.customer.full_name),
      service_opening_line_hi: buildServiceOpeningLineHi(hasHistory, vehicleModel),
      service_opening_line_en: buildServiceOpeningLineEn(hasHistory, vehicleModel),
    },
  });

  const { error } = await admin
    .from("leads")
    .update({ next_followup_at: new Date(Date.now() + 20 * 60 * 1000).toISOString() })
    .eq("id", lead.id);
  if (error) throw error;

  return { executionId: execution_id };
}
