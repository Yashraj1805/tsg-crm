import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { simulatedOutcome } from "@/lib/ai-simulator";
import { DEMO_OUTCOMES, inCallingWindow, pickWeighted, type Knowledge } from "@/lib/ai/brain";
import { dispatchBolnaCall } from "@/lib/bolna/dispatch";
import { dispatchQcallCall } from "@/lib/qcall/dispatch";

const isDemo = () => process.env.DEMO_MODE === "1";

export type RoundResult = {
  company: string;
  skipped?: string;
  called: number;
  handoffs: number;
  closed: number;
  byOutcome: Record<string, number>;
};

type DueLead = {
  lead_id: string;
  ai_agent_id: string | null;
  full_name: string | null;
  phone: string;
  kind: string;
  model: string | null;
  attempts: number;
};

type AgentRow = {
  id: string;
  provider: string;
  config: { bolna_agent_id?: string; qcall_assistant_id?: string; qcall_dialer_id?: string } | null;
};
type VehicleInfo = { model: string | null; registration_no: string | null; last_service_date: string | null; next_service_due: string | null };

/** Knowledge the AI may quote for a company, with model names resolved. */
export async function loadKnowledge(companyId: string): Promise<Knowledge[]> {
  const { data } = await createAdminClient()
    .from("knowledge_items")
    .select("kind, title, body, data, model:vehicle_models(model)")
    .eq("company_id", companyId)
    .eq("active", true)
    // An expired offer must stop being quoted the day after it ends.
    .or(`valid_until.is.null,valid_until.gte.${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date())}`)
    .order("sort");
  return (data ?? []).map((k: { kind: string; title: string; body: string; data: Record<string, unknown>; model: unknown }) => {
    const m = Array.isArray(k.model) ? k.model[0] : k.model;
    return { kind: k.kind, title: k.title, body: k.body, data: k.data ?? {}, model: (m as { model?: string } | null)?.model ?? null };
  });
}

/**
 * One AI round for a company: take the leads whose AI follow-up is due and
 * "call" them.
 *
 * DEMO: the call is simulated -- a plausible result for the pipeline,
 * applied through apply_call_outcome exactly as a real webhook would be.
 * Live: a lead whose AI agent is a connected Bolna agent (ai_agents.config
 * ->> 'bolna_agent_id') gets a real call placed via Bolna, or, if its agent
 * is a connected QCall agent (config ->> 'qcall_assistant_id' / 'qcall_
 * dialer_id'), via QCall. Either way the outcome isn't known yet when this
 * returns -- it arrives later at /api/webhooks/bolna or /api/webhooks/qcall,
 * which call apply_call_outcome themselves. A lead whose agent isn't
 * connected yet (Rootle, Phase 2) is left alone and tried again next round.
 *
 * Always respects the company's autopilot switch, its calling window and
 * round size; ai_due_leads already leaves out do-not-call customers and
 * leads with a person.
 */
export async function runAiRound(
  companyId: string,
  opts: { force?: boolean; ignoreWindow?: boolean } = {}
): Promise<RoundResult> {
  const admin = createAdminClient();
  const [{ data: company }, { data: settings }] = await Promise.all([
    admin.from("companies").select("code").eq("id", companyId).single(),
    admin.from("ai_settings").select("*").eq("company_id", companyId).single(),
  ]);
  const result: RoundResult = { company: company?.code ?? "?", called: 0, handoffs: 0, closed: 0, byOutcome: {} };
  if (!settings) return { ...result, skipped: "no AI settings" };
  if (!settings.autopilot_enabled && !opts.force) return { ...result, skipped: "autopilot is off" };
  // ignoreWindow exists only for trying the demo at night; the scheduled
  // job never passes it.
  if (!opts.ignoreWindow && !inCallingWindow(settings.calling_start, settings.calling_end)) {
    return { ...result, skipped: `outside calling hours (${settings.calling_start.slice(0, 5)}–${settings.calling_end.slice(0, 5)} IST)` };
  }

  const { data: due, error } = await admin.rpc("ai_due_leads", {
    p_company: companyId,
    p_ai_agent: null,
    p_limit: settings.round_size,
  });
  if (error) throw new Error(error.message);

  const { data: agents } = await admin.from("ai_agents").select("id, provider, config");
  const agentById = new Map((agents ?? []).map((a) => [a.id, a as AgentRow]));
  const dueLeads = (due ?? []) as DueLead[];

  // Only needed live: ai_due_leads doesn't carry vehicle details, and the
  // demo path never reads them.
  const vehicleByLead = new Map<string, VehicleInfo>();
  if (!isDemo() && dueLeads.length) {
    const { data: rows } = await admin
      .from("leads")
      .select("id, vehicle:vehicles(model, registration_no, last_service_date, next_service_due)")
      .in("id", dueLeads.map((l) => l.lead_id));
    for (const row of rows ?? []) {
      const v = Array.isArray(row.vehicle) ? row.vehicle[0] : row.vehicle;
      if (v) vehicleByLead.set(row.id, v as VehicleInfo);
    }
  }

  for (const l of dueLeads) {
    if (isDemo()) {
      const weights = DEMO_OUTCOMES[l.kind] ?? DEMO_OUTCOMES.default;
      const code = pickWeighted(weights);
      const payload = simulatedOutcome(code, { model: l.model, name: l.full_name });
      const { data: r, error: e } = await admin.rpc("apply_call_outcome", {
        p_lead: l.lead_id,
        p_provider: agentById.get(l.ai_agent_id ?? "")?.provider ?? "internal",
        p_ai_agent: l.ai_agent_id,
        // Every AI call opens with the company's recording disclosure.
        p: { ...payload, transcript: payload.transcript ? `AI: ${settings.call_disclosure}\n${payload.transcript}` : null },
      });
      if (e) continue;
      result.called += 1;
      result.byOutcome[code] = (result.byOutcome[code] ?? 0) + 1;
      if (r?.handoff) result.handoffs += 1;
      if (r?.stage === "Lost" || r?.stage === "Junk") result.closed += 1;
      continue;
    }

    const agent = l.ai_agent_id ? agentById.get(l.ai_agent_id) : undefined;
    const customer = { full_name: l.full_name, phone: l.phone, dnd: false }; // ai_due_leads already excludes dnd customers

    if (agent?.provider === "qcall") {
      const { qcall_assistant_id, qcall_dialer_id } = agent.config ?? {};
      if (!qcall_assistant_id || !qcall_dialer_id) continue; // not connected yet -- stays due, retried next round
      try {
        await dispatchQcallCall(admin, { assistantId: qcall_assistant_id, dialerId: qcall_dialer_id }, { id: l.lead_id, customer });
        result.called += 1; // dispatched -- the real outcome lands later via the webhook, not here
      } catch (err) {
        console.error("qcall dispatch", l.lead_id, err);
      }
      continue;
    }

    const bolnaAgentId = agent?.config?.bolna_agent_id;
    if (!bolnaAgentId) continue; // not connected yet (Rootle, Phase 2) -- stays due, retried next round
    try {
      await dispatchBolnaCall(admin, bolnaAgentId, {
        id: l.lead_id,
        customer,
        vehicle: vehicleByLead.get(l.lead_id) ?? null,
      });
      result.called += 1; // dispatched -- the real outcome lands later via the webhook, not here
    } catch (err) {
      console.error("bolna dispatch", l.lead_id, err);
    }
  }
  return result;
}

/** Every company with the autopilot on (the scheduled job). */
export async function runAllAutopilots(): Promise<RoundResult[]> {
  const { data } = await createAdminClient().from("ai_settings").select("company_id").eq("autopilot_enabled", true);
  const out: RoundResult[] = [];
  for (const row of data ?? []) out.push(await runAiRound(row.company_id));
  return out;
}
