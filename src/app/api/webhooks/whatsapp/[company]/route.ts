import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { whatsAppConfig } from "@/lib/whatsapp/client";
import { verifyWebhookSignature } from "@/lib/whatsapp/verify";
import { normalizePhone } from "@/lib/phone";
import { chatbotReply } from "@/lib/ai/brain";
import { loadKnowledge } from "@/lib/ai/autopilot";
import type { PipelineKind } from "@/lib/types/crm";

// ACR has no new_car pipeline (it's a repair-only workshop); GT/HH default
// to new_car like everywhere else a pipeline_kind isn't given.
function defaultPipelineKind(companyCode: string): PipelineKind {
  return companyCode === "ACR" ? "service" : "new_car";
}

export const dynamic = "force-dynamic";

type WhatsAppEvent = {
  id: string;
  event: string;
  tenant_id: string;
  workspace_id: string;
  created_at: string;
  data: {
    conversation_id?: string;
    contact?: { id: string; name: string | null; phone: string; contact_is_new?: boolean };
    message?: { wamid: string; type: string; body: string };
    wamid?: string;
    to?: string;
    body?: string;
    template?: string;
    source?: string;
    [key: string]: unknown;
  };
};

/**
 * POST /api/webhooks/whatsapp/[company] — deliveries from TSG's own
 * WhatsApp platform (whatsapp.thesachdevgroup.com), one URL per company
 * (acr / gt / hh) so there's no need to trust workspace_id in the body.
 *
 * Subscribe to "Message Received", "Chatbot Handoff", "Session Message
 * Sent" and "Template Message Sent" in that platform's Settings →
 * Webhooks — not also "New Contact Message" (its own docs warn that
 * fires *in addition to* Message Received for the same first message,
 * which would double-process it here).
 *
 * Every inbound message opens/updates a lead and is written to its
 * timeline, and is read for intent (price, test drive, finance,
 * exchange, service, complaint...) to qualify the lead the same way a
 * real AI call result would -- stage, temperature, extracted details --
 * through the same apply_call_outcome every channel uses. A chatbot
 * handoff puts the lead in front of a person. No reply is ever sent by
 * us: that platform's own bot (or a person) answers the customer -- but
 * its replies (and templates) are logged here too, via the *.sent
 * events, so the CRM's WhatsApp panel shows the whole conversation and
 * not just our side of it. Sends made through our own CRM (source:
 * "api" -- the "Call now"/send dialog and the AI outreach cron) are
 * skipped here because those already log themselves synchronously.
 */
export async function POST(req: Request, { params }: { params: Promise<{ company: string }> }) {
  const { company } = await params;
  const code = company.toUpperCase();
  const cfg = whatsAppConfig(code);
  if (!cfg || !cfg.webhookSecret) return NextResponse.json({ error: "This company's WhatsApp webhook isn't configured" }, { status: 404 });

  const raw = await req.text();
  const signed = verifyWebhookSignature(cfg.webhookSecret, raw, req.headers.get("x-tsg-timestamp"), req.headers.get("x-tsg-signature"));
  if (!signed) return NextResponse.json({ error: "Bad signature" }, { status: 401 });

  let evt: WhatsAppEvent;
  try {
    evt = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: companyRow } = await admin.from("companies").select("id, code").eq("code", code).maybeSingle();
  if (!companyRow) return NextResponse.json({ error: "Unknown company" }, { status: 404 });

  try {
    if (evt.event === "message.received") await handleMessageReceived(admin, companyRow.id, code, evt);
    else if (evt.event === "chatbot.handoff") await handleChatbotHandoff(admin, companyRow.id, evt);
    else if (evt.event === "session_message.sent" || evt.event === "template_message.sent") await handleMessageSent(admin, companyRow.id, evt);
    // Every other subscribed event is accepted but not acted on yet.
  } catch (err) {
    console.error("whatsapp webhook", evt.event, err);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 }); // non-2xx -> they retry
  }
  return NextResponse.json({ received: true });
}

type Admin = ReturnType<typeof createAdminClient>;

async function leadForContact(
  admin: Admin,
  companyId: string,
  companyCode: string,
  phone: string,
  name: string | null,
  conversationId?: string
) {
  const { data, error } = await admin.rpc("create_or_merge_lead", {
    p: {
      company_id: companyId,
      pipeline_kind: defaultPipelineKind(companyCode),
      phone,
      name: name || undefined,
      source_code: "whatsapp",
      created_via: "integration",
      external_ref: conversationId,
    },
  });
  if (error) throw error;
  return data as { lead_id: string; lead_no: string; duplicate: boolean };
}

async function handleMessageReceived(admin: Admin, companyId: string, companyCode: string, evt: WhatsAppEvent) {
  const contact = evt.data.contact;
  const message = evt.data.message;
  const phone = normalizePhone(contact?.phone);
  if (!phone || !message) return; // nothing we can act on

  const lead = await leadForContact(admin, companyId, companyCode, phone, contact?.name ?? null, evt.data.conversation_id);

  // Retries are at-least-once; skip if this message is already on the timeline.
  const { data: seen } = await admin
    .from("activities")
    .select("id")
    .eq("lead_id", lead.lead_id)
    .contains("meta", { wamid: message.wamid })
    .maybeSingle();
  if (seen) return;

  const { data: leadRow } = await admin
    .from("leads")
    .select("customer_id, interest_model_id, model:vehicle_models(model)")
    .eq("id", lead.lead_id)
    .single();
  const currentModel = leadRow ? (Array.isArray(leadRow.model) ? leadRow.model[0] : leadRow.model)?.model ?? null : null;

  await admin.from("activities").insert({
    lead_id: lead.lead_id,
    customer_id: leadRow?.customer_id,
    company_id: companyId,
    kind: "whatsapp",
    direction: "inbound",
    actor_type: "system",
    provider: "own_whatsapp",
    body: message.body ?? `[${message.type}]`,
    meta: { wamid: message.wamid, conversation_id: evt.data.conversation_id, from: "customer" },
  });
  if (!message.body) return; // nothing to read intent from (an image, a sticker...)

  // Reads what the customer said and, when it matches a known intent
  // (price, test drive, finance, exchange, service, complaint...),
  // qualifies the lead the same way a real AI call result would --
  // stage, temperature, extracted details -- through the same
  // apply_call_outcome every other channel uses. This never sends a
  // reply: that platform's own bot answers the customer.
  const [{ data: company }, { data: models }, { data: bot }, knowledge] = await Promise.all([
    admin.from("companies").select("code, name").eq("id", companyId).single(),
    admin.from("vehicle_models").select("model").eq("company_id", companyId).eq("on_sale", true).order("sort"),
    admin.from("ai_agents").select("id").eq("provider", "own_whatsapp").limit(1).maybeSingle(),
    loadKnowledge(companyId),
  ]);

  const answer = chatbotReply(message.body, {
    company: company?.name ?? "TSG",
    models: (models ?? []).map((m: { model: string }) => m.model),
    knowledge,
    currentModel,
    isWorkshop: company?.code === "ACR",
  });
  if (!answer.code) return; // a greeting or small talk -- nothing to qualify yet

  await admin.rpc("apply_call_outcome", {
    p_lead: lead.lead_id,
    p_provider: "own_whatsapp",
    p_ai_agent: bot?.id ?? null,
    p: {
      code: answer.code,
      channel: "whatsapp",
      direction: "inbound",
      summary: answer.summary,
      transcript: `Customer: ${message.body}`,
      extracted: answer.extracted ?? {},
    },
  });
}

async function handleChatbotHandoff(admin: Admin, companyId: string, evt: WhatsAppEvent) {
  const phone = normalizePhone(evt.data.contact?.phone);
  if (!phone) return;
  const { data: customer } = await admin.from("customers").select("id").eq("phone", phone).maybeSingle();
  if (!customer) return;
  const { data: lead } = await admin
    .from("leads")
    .select("id")
    .eq("company_id", companyId)
    .eq("customer_id", customer.id)
    .eq("stage_category", "open")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!lead) return;
  await admin.rpc("handoff_lead", { p_lead: lead.id, p_reason: "WhatsApp bot handed the chat to a person", p_actor: "ai_chatbot" });
}

/**
 * A message the *other* side of our integration sent -- normally the
 * platform's own chatbot replying straight to the customer, which our
 * app never sees otherwise. Sends made through our own CRM carry
 * source: "api" and are skipped, since sendWhatsAppText/sendWhatsAppTemplate
 * and the AI outreach cron already log those themselves right after sending.
 */
async function handleMessageSent(admin: Admin, companyId: string, evt: WhatsAppEvent) {
  if (evt.data.source === "api") return;
  const wamid = evt.data.wamid;
  const phone = normalizePhone(evt.data.contact?.phone ?? evt.data.to);
  if (!wamid || !phone) return;

  const { data: customer } = await admin.from("customers").select("id").eq("phone", phone).maybeSingle();
  if (!customer) return;
  const { data: lead } = await admin
    .from("leads")
    .select("id")
    .eq("company_id", companyId)
    .eq("customer_id", customer.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!lead) return;

  const { data: seen } = await admin.from("activities").select("id").eq("lead_id", lead.id).contains("meta", { wamid }).maybeSingle();
  if (seen) return;

  const body = evt.data.body ?? (evt.data.template ? `Template: ${evt.data.template}` : "[message]");
  await admin.from("activities").insert({
    lead_id: lead.id,
    customer_id: customer.id,
    company_id: companyId,
    kind: "whatsapp",
    direction: "outbound",
    actor_type: "ai_chatbot",
    provider: "own_whatsapp",
    body,
    meta: { wamid, conversation_id: evt.data.conversation_id, source: evt.data.source ?? null },
  });
}
