"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { dispatchBolnaCall } from "@/lib/bolna/dispatch";
import type { ActionResult } from "@/lib/types/crm";

const uuid = z.string().uuid();
const isDemo = () => process.env.DEMO_MODE === "1";

type BolnaAgentConfig = { bolna_agent_id?: string } | null;
type ResolvedCustomer = { full_name: string | null; phone: string; dnd: boolean };
type ResolvedVehicle = { model: string | null; registration_no: string | null; last_service_date: string | null; next_service_due: string | null } | null;
type ResolveResult =
  | { ok: false; error: string }
  | { ok: true; bolnaAgentId: string; customer: ResolvedCustomer; vehicle: ResolvedVehicle };

async function resolveBolnaAgent(leadId: string): Promise<ResolveResult> {
  const supabase = await createClient();
  const { data: lead } = await supabase
    .from("leads")
    .select(
      "id, ai_agent_id, customer:customers(full_name, phone, dnd), vehicle:vehicles(model, registration_no, last_service_date, next_service_due), pipeline:pipelines(default_ai_agent_id)"
    )
    .eq("id", leadId)
    .maybeSingle();
  if (!lead) return { ok: false, error: "Lead not found." };

  const customer = Array.isArray(lead.customer) ? lead.customer[0] : lead.customer;
  const vehicle = Array.isArray(lead.vehicle) ? lead.vehicle[0] : lead.vehicle;
  const pipeline = Array.isArray(lead.pipeline) ? lead.pipeline[0] : lead.pipeline;
  if (!customer) return { ok: false, error: "Lead not found." };

  const agentId = lead.ai_agent_id ?? pipeline?.default_ai_agent_id ?? null;
  if (!agentId) return { ok: false, error: "This lead has no AI caller assigned." };

  const { data: agent } = await supabase.from("ai_agents").select("id, name, config").eq("id", agentId).maybeSingle();
  const config = agent?.config as BolnaAgentConfig;
  const bolnaAgentId = config?.bolna_agent_id;
  if (!bolnaAgentId) return { ok: false, error: `"${agent?.name ?? "This lead's AI agent"}" is not a connected Bolna agent.` };

  return { ok: true, bolnaAgentId, customer, vehicle: vehicle ?? null };
}

/** Can this lead be called right now via Bolna? Drives whether the "Call now" button shows at all. */
export async function canCallLeadViaBolna(leadId: string): Promise<boolean> {
  if (!uuid.safeParse(leadId).success) return false;
  const r = await resolveBolnaAgent(leadId);
  return r.ok;
}

/**
 * Places a real outbound call for one lead right now, via the Bolna agent
 * assigned to it (or its pipeline's default). The outcome is not known
 * synchronously — Bolna posts it to /api/webhooks/bolna once the call ends,
 * which is what actually updates the lead.
 */
export async function callLeadNowViaBolna(leadId: string): Promise<ActionResult<{ executionId: string }>> {
  const s = await requireUser();
  if (!isAdminRole(s.profile.role) && s.profile.role !== "sales_manager" && s.profile.role !== "service_advisor") {
    return { ok: false, error: "You don't have permission to place AI calls." };
  }
  if (isDemo()) return { ok: false, error: "Real calls are disabled in demo mode. Use \"Simulate AI call\" instead." };
  if (!uuid.safeParse(leadId).success) return { ok: false, error: "Invalid lead." };

  const resolved = await resolveBolnaAgent(leadId);
  if (!resolved.ok) return { ok: false, error: resolved.error };
  if (resolved.customer.dnd) return { ok: false, error: "This customer is on the do-not-call list." };

  try {
    const admin = createAdminClient();
    const { executionId } = await dispatchBolnaCall(admin, resolved.bolnaAgentId, {
      id: leadId,
      customer: resolved.customer,
      vehicle: resolved.vehicle,
    });
    revalidatePath(`/crm/leads/${leadId}`);
    return { ok: true, data: { executionId } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not place the call." };
  }
}
