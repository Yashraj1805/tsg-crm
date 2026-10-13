import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { simulatedOutcome } from "@/lib/ai-simulator";
import { DEMO_OUTCOMES, inCallingWindow, pickWeighted, type Knowledge } from "@/lib/ai/brain";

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
  kind: string;
  model: string | null;
  attempts: number;
};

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
 * applied through apply_call_outcome exactly as a real Rootle / Qcall
 * webhook would be. Live, this function instead sends each lead to the
 * provider's dialer, and the results arrive later at /api/ai/outcome.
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

  const { data: agents } = await admin.from("ai_agents").select("id, provider");
  const providerOf = new Map((agents ?? []).map((a: { id: string; provider: string }) => [a.id, a.provider]));

  for (const l of (due ?? []) as DueLead[]) {
    const weights = DEMO_OUTCOMES[l.kind] ?? DEMO_OUTCOMES.default;
    const code = pickWeighted(weights);
    const payload = simulatedOutcome(code, { model: l.model, name: l.full_name });
    const { data: r, error: e } = await admin.rpc("apply_call_outcome", {
      p_lead: l.lead_id,
      p_provider: providerOf.get(l.ai_agent_id ?? "") ?? "internal",
      p_ai_agent: l.ai_agent_id,
      // Every AI call opens with the company's recording disclosure.
      p: { ...payload, transcript: payload.transcript ? `AI: ${settings.call_disclosure}\n${payload.transcript}` : null },
    });
    if (e) continue;
    result.called += 1;
    result.byOutcome[code] = (result.byOutcome[code] ?? 0) + 1;
    if (r?.handoff) result.handoffs += 1;
    if (r?.stage === "Lost" || r?.stage === "Junk") result.closed += 1;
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
