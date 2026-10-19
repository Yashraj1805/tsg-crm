"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { activeCompanyId, requireUser, type SessionUser } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { runAiRound, loadKnowledge, type RoundResult } from "@/lib/ai/autopilot";
import { chatbotReply } from "@/lib/ai/brain";
import { normalizePhone } from "@/lib/phone";
import type { ActionResult } from "@/lib/types/crm";

const uuid = z.string().uuid();
const isDemo = () => process.env.DEMO_MODE === "1";

/** The company a person may act on: their own, or (group admin) the one asked for. */
async function companyFor(s: SessionUser, requested: string | null | undefined): Promise<string | null> {
  if (s.profile.role === "group_admin") {
    if (requested && uuid.safeParse(requested).success) return requested;
    return activeCompanyId(s);
  }
  return s.profile.company_id;
}

// ---------------------------------------------------------------------
// Autopilot
// ---------------------------------------------------------------------
export async function runAiRoundNow(input: { companyId: string; ignoreWindow?: boolean }): Promise<ActionResult<RoundResult>> {
  const s = await requireUser();
  if (!isAdminRole(s.profile.role) && s.profile.role !== "sales_manager") {
    return { ok: false, error: "Only admins and sales managers can run the AI." };
  }
  if (!isDemo()) return { ok: false, error: "Live AI calling needs Rootle / Qcall connected (Phase 2)." };
  const companyId = await companyFor(s, input.companyId);
  if (!companyId || companyId !== input.companyId) return { ok: false, error: "Pick a company." };
  try {
    const r = await runAiRound(companyId, { force: true, ignoreWindow: input.ignoreWindow });
    revalidatePath("/crm", "layout");
    return { ok: true, data: r };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The AI round failed." };
  }
}

const settingsSchema = z.object({
  autopilot_enabled: z.boolean(),
  calling_start: z.string().regex(/^\d{2}:\d{2}$/),
  calling_end: z.string().regex(/^\d{2}:\d{2}$/),
  round_size: z.number().int().min(1).max(1000),
  ai_may_close_junk: z.boolean(),
  ai_may_close_lost: z.boolean(),
  handoff_sla_minutes: z.number().int().min(1).max(1440),
  call_disclosure: z.string().trim().min(10).max(300),
  stale_lead_days: z.number().int().min(1).max(90),
  service_due_days_before: z.number().int().min(1).max(60),
  insurance_renewal_days_before: z.number().int().min(1).max(90),
  anniversary_template: z.string().trim().max(200).nullable(),
  whatsapp_opening_template: z.string().trim().max(200).nullable(),
  whatsapp_nudge_template: z.string().trim().max(200).nullable(),
  whatsapp_nudge_after_hours: z.number().int().min(1).max(240),
  whatsapp_final_template: z.string().trim().max(200).nullable(),
  whatsapp_final_after_hours: z.number().int().min(1).max(240),
});

export async function updateAiSettings(companyId: string, input: z.input<typeof settingsSchema>): Promise<ActionResult> {
  const s = await requireUser();
  if (!isAdminRole(s.profile.role)) return { ok: false, error: "Only admins can change what the AI may do." };
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the settings." };
  const p = parsed.data;
  if (p.calling_start < "09:00" || p.calling_end > "21:00" || p.calling_start >= p.calling_end) {
    return { ok: false, error: "Calling hours must be within 09:00–21:00 (TRAI) and start before they end." };
  }
  const supabase = await createClient();
  const { error, count } = await supabase.from("ai_settings").update(p, { count: "exact" }).eq("company_id", companyId);
  if (error) return { ok: false, error: error.message };
  if (!count) return { ok: false, error: "You can't change this company's AI settings." };
  revalidatePath("/crm/ai");
  return { ok: true };
}

// ---------------------------------------------------------------------
// Knowledge base
// ---------------------------------------------------------------------
const knowledgeSchema = z.object({
  id: uuid.optional(),
  kind: z.enum(["price", "offer", "finance", "service", "insurance", "faq", "guardrail", "script"]),
  title: z.string().trim().min(2).max(120),
  body: z.string().trim().max(2000),
  model_id: uuid.nullable().optional(),
  ex_showroom: z.number().nonnegative().max(1e9).nullable().optional(),
  on_road: z.number().nonnegative().max(1e9).nullable().optional(),
  valid_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  active: z.boolean(),
});

export async function saveKnowledgeItem(input: z.input<typeof knowledgeSchema>): Promise<ActionResult> {
  const s = await requireUser();
  if (!isAdminRole(s.profile.role)) return { ok: false, error: "Only admins edit the knowledge base." };
  const parsed = knowledgeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const companyId = await companyFor(s, null);
  if (!companyId) return { ok: false, error: "Pick a company in the sidebar." };
  const { id, ex_showroom, on_road, ...rest } = parsed.data;
  const data: Record<string, number> = {};
  if (ex_showroom != null) data.ex_showroom = ex_showroom;
  if (on_road != null) data.on_road = on_road;
  const row = { ...rest, model_id: rest.model_id ?? null, valid_until: rest.valid_until ?? null, data, company_id: companyId };

  const supabase = await createClient();
  const { error } = id
    ? await supabase.from("knowledge_items").update(row).eq("id", id).eq("company_id", companyId)
    : await supabase.from("knowledge_items").insert(row);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/crm/settings/knowledge");
  return { ok: true };
}

export async function deleteKnowledgeItem(id: string): Promise<ActionResult> {
  const s = await requireUser();
  if (!isAdminRole(s.profile.role)) return { ok: false, error: "Only admins edit the knowledge base." };
  const supabase = await createClient();
  const { error, count } = await supabase.from("knowledge_items").delete({ count: "exact" }).eq("id", id);
  if (error) return { ok: false, error: error.message };
  if (!count) return { ok: false, error: "Not found." };
  revalidatePath("/crm/settings/knowledge");
  return { ok: true };
}

// ---------------------------------------------------------------------
// Chatbot demo
// ---------------------------------------------------------------------
const chatSchema = z.object({
  companyId: uuid,
  phone: z.string().trim().min(8).max(20),
  name: z.string().trim().max(80).optional(),
  message: z.string().trim().min(1).max(1000),
  leadId: uuid.optional(),
});

export type ChatTurn = { reply: string; leadId: string; leadNo: string; stage: string | null; handoff: boolean; code: string | null };

/**
 * DEMO: one message from a customer to the WhatsApp / website chatbot.
 *
 * The first message opens (or merges into) a lead with source "Website
 * Chatbot"; every turn is logged on the lead's timeline; replies that
 * change the lead (price shared, test drive booked, wants a person...) go
 * through apply_call_outcome like any AI result. Live, the same happens
 * when the TSG WhatsApp platform posts to /api/ai/outcome.
 */
export async function chatbotMessage(input: z.input<typeof chatSchema>): Promise<ActionResult<ChatTurn>> {
  const s = await requireUser();
  if (!isDemo()) return { ok: false, error: "The chatbot simulator is only available in demo mode." };
  const parsed = chatSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the message." };
  const p = parsed.data;
  const companyId = await companyFor(s, p.companyId);
  if (companyId !== p.companyId) return { ok: false, error: "You can only chat as your own company." };
  const phone = normalizePhone(p.phone);
  if (!phone) return { ok: false, error: "Enter a valid phone number." };

  const admin = createAdminClient();
  const [{ data: company }, { data: models }, { data: bot }, knowledge] = await Promise.all([
    admin.from("companies").select("code, name").eq("id", companyId).single(),
    admin.from("vehicle_models").select("model").eq("company_id", companyId).eq("on_sale", true).order("sort"),
    admin.from("ai_agents").select("id").eq("provider", "own_whatsapp").limit(1).maybeSingle(),
    loadKnowledge(companyId),
  ]);
  const isWorkshop = company?.code === "ACR";

  let lead: { id: string; lead_no: string; customer_id: string; model: string | null } | null = null;
  if (p.leadId) {
    const { data } = await admin
      .from("leads")
      .select("id, lead_no, customer_id, model:vehicle_models(model)")
      .eq("id", p.leadId)
      .eq("company_id", companyId)
      .maybeSingle();
    if (data) {
      const m = Array.isArray(data.model) ? data.model[0] : data.model;
      lead = { id: data.id, lead_no: data.lead_no, customer_id: data.customer_id, model: (m as { model?: string } | null)?.model ?? null };
    }
  }

  const answer = chatbotReply(p.message, {
    company: company?.name ?? "TSG",
    models: (models ?? []).map((m: { model: string }) => m.model),
    knowledge,
    currentModel: lead?.model ?? null,
    isWorkshop,
  });

  if (!lead) {
    const { data: created, error } = await admin.rpc("create_or_merge_lead", {
      p: {
        company_id: companyId,
        pipeline_kind: answer.pipeline,
        phone,
        name: p.name || undefined,
        source_code: "chatbot",
        created_via: "ai_chatbot",
        model_name: (answer.extracted?.model_name as string | undefined) ?? undefined,
      },
    });
    if (error) return { ok: false, error: error.message };
    lead = { id: created.lead_id, lead_no: created.lead_no, customer_id: "", model: null };
    const { data: row } = await admin.from("leads").select("customer_id").eq("id", lead.id).single();
    lead.customer_id = row?.customer_id ?? "";
  }

  // The customer's own words.
  await admin.from("activities").insert({
    lead_id: lead.id,
    customer_id: lead.customer_id,
    company_id: companyId,
    kind: "whatsapp",
    direction: "inbound",
    actor_type: "system",
    body: p.message,
    meta: { from: "customer" },
  });

  let stage: string | null = null;
  let handoff = false;
  if (answer.code) {
    const { data: r, error } = await admin.rpc("apply_call_outcome", {
      p_lead: lead.id,
      p_provider: "own_whatsapp",
      p_ai_agent: bot?.id ?? null,
      p: {
        code: answer.code,
        channel: "whatsapp",
        direction: "outbound",
        summary: answer.summary,
        transcript: `Customer: ${p.message}\nBot: ${answer.reply}`,
        extracted: answer.extracted ?? {},
      },
    });
    if (error) return { ok: false, error: error.message };
    stage = r?.stage ?? null;
    handoff = Boolean(r?.handoff);
  } else {
    await admin.from("activities").insert({
      lead_id: lead.id,
      customer_id: lead.customer_id,
      company_id: companyId,
      kind: "whatsapp",
      direction: "outbound",
      actor_type: "ai_chatbot",
      ai_agent_id: bot?.id ?? null,
      provider: "own_whatsapp",
      body: answer.reply,
    });
  }

  revalidatePath("/crm", "layout");
  return { ok: true, data: { reply: answer.reply, leadId: lead.id, leadNo: lead.lead_no, stage, handoff, code: answer.code ?? null } };
}
