"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { dispatchQcallCall } from "@/lib/qcall/dispatch";
import type { ActionResult } from "@/lib/types/crm";

const uuid = z.string().uuid();
const isDemo = () => process.env.DEMO_MODE === "1";

type QcallAgentConfig = { qcall_assistant_id?: string; qcall_dialer_id?: string } | null;
type ResolvedCustomer = { full_name: string | null; phone: string; dnd: boolean };
type ResolveResult =
  | { ok: false; error: string }
  | { ok: true; assistantId: string; dialerId: string; customer: ResolvedCustomer };

async function resolveQcallAgent(leadId: string): Promise<ResolveResult> {
  const supabase = await createClient();
  const { data: lead } = await supabase
    .from("leads")
    .select("id, ai_agent_id, customer:customers(full_name, phone, dnd), pipeline:pipelines(default_ai_agent_id)")
    .eq("id", leadId)
    .maybeSingle();
  if (!lead) return { ok: false, error: "Lead not found." };

  const customer = Array.isArray(lead.customer) ? lead.customer[0] : lead.customer;
  const pipeline = Array.isArray(lead.pipeline) ? lead.pipeline[0] : lead.pipeline;
  if (!customer) return { ok: false, error: "Lead not found." };

  const agentId = lead.ai_agent_id ?? pipeline?.default_ai_agent_id ?? null;
  if (!agentId) return { ok: false, error: "This lead has no AI caller assigned." };

  const { data: agent } = await supabase.from("ai_agents").select("id, name, config").eq("id", agentId).maybeSingle();
  const config = agent?.config as QcallAgentConfig;
  const assistantId = config?.qcall_assistant_id;
  const dialerId = config?.qcall_dialer_id;
  if (!assistantId || !dialerId) return { ok: false, error: `"${agent?.name ?? "This lead's AI agent"}" is not a connected QCall agent.` };

  return { ok: true, assistantId, dialerId, customer };
}

/** Can this lead be called right now via QCall? Drives whether the "Call now" button shows at all. */
export async function canCallLeadViaQcall(leadId: string): Promise<boolean> {
  if (!uuid.safeParse(leadId).success) return false;
  const r = await resolveQcallAgent(leadId);
  return r.ok;
}

/**
 * Places a real outbound call for one lead right now, via the QCall agent
 * assigned to it (or its pipeline's default). The outcome is not known
 * synchronously -- QCall posts it to /api/webhooks/qcall once the call
 * ends, which is what actually updates the lead (see src/lib/qcall/dispatch.ts).
 */
export async function callLeadNowViaQcall(leadId: string): Promise<ActionResult> {
  const s = await requireUser();
  if (!isAdminRole(s.profile.role) && s.profile.role !== "sales_manager" && s.profile.role !== "service_advisor") {
    return { ok: false, error: "You don't have permission to place AI calls." };
  }
  if (isDemo()) return { ok: false, error: 'Real calls are disabled in demo mode. Use "Simulate AI call" instead.' };
  if (!uuid.safeParse(leadId).success) return { ok: false, error: "Invalid lead." };

  const resolved = await resolveQcallAgent(leadId);
  if (!resolved.ok) return { ok: false, error: resolved.error };
  if (resolved.customer.dnd) return { ok: false, error: "This customer is on the do-not-call list." };

  try {
    const admin = createAdminClient();
    await dispatchQcallCall(admin, { assistantId: resolved.assistantId, dialerId: resolved.dialerId }, { id: leadId, customer: resolved.customer });
    revalidatePath(`/crm/leads/${leadId}`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not place the call." };
  }
}
