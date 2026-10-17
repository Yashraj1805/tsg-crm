"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { whatsAppConfig, listTemplates, sendTemplate, sendText, renderTemplate, type WhatsAppTemplate } from "@/lib/whatsapp/client";
import type { ActionResult } from "@/lib/types/crm";

const uuid = z.string().uuid();

async function leadCompanyCode(leadId: string): Promise<{ code: string; phone: string } | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("leads")
    .select("company:companies(code), customer:customers(phone)")
    .eq("id", leadId)
    .maybeSingle();
  if (!data) return null;
  const company = Array.isArray(data.company) ? data.company[0] : data.company;
  const customer = Array.isArray(data.customer) ? data.customer[0] : data.customer;
  if (!company?.code || !customer?.phone) return null;
  return { code: company.code, phone: customer.phone };
}

/** Approved templates for the lead's company, or an error if it isn't connected yet. */
export async function listWhatsAppTemplates(leadId: string): Promise<ActionResult<WhatsAppTemplate[]>> {
  await requireUser();
  if (!uuid.safeParse(leadId).success) return { ok: false, error: "Invalid lead." };
  const found = await leadCompanyCode(leadId);
  if (!found) return { ok: false, error: "Lead not found." };
  const cfg = whatsAppConfig(found.code);
  if (!cfg) return { ok: false, error: "WhatsApp isn't connected for this company yet." };
  try {
    return { ok: true, data: await listTemplates(cfg) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not reach the WhatsApp platform." };
  }
}

const sendSchema = z.object({
  leadId: uuid,
  template: z.string().min(1).max(200),
  variables: z.record(z.string(), z.string()).optional(),
});

/** Sends an approved template to the lead's customer and logs it on the timeline. */
export async function sendWhatsAppTemplate(input: z.input<typeof sendSchema>): Promise<ActionResult> {
  await requireUser();
  const parsed = sendSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const { leadId, template, variables } = parsed.data;

  const found = await leadCompanyCode(leadId);
  if (!found) return { ok: false, error: "Lead not found." };
  const cfg = whatsAppConfig(found.code);
  if (!cfg) return { ok: false, error: "WhatsApp isn't connected for this company yet." };

  let body = `Sent template "${template}"`; // fallback if the template lookup below fails
  try {
    const templates = await listTemplates(cfg);
    const tpl = templates.find((t) => t.name === template);
    if (tpl) body = renderTemplate(tpl, variables);
  } catch {
    // Not fatal -- the fallback label still says something useful.
  }

  try {
    await sendTemplate(cfg, { to: found.phone, template, variables });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not send the message." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("log_lead_activity", {
    p_lead: leadId,
    p_kind: "whatsapp",
    p_outcome: "template_sent",
    p_body: body,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/crm/leads/${leadId}`);
  return { ok: true };
}

const sendTextSchema = z.object({
  leadId: uuid,
  body: z.string().trim().min(1).max(4000),
});

/** Free-form reply inside the 24-hour window opened by the customer's last message. */
export async function sendWhatsAppText(input: z.input<typeof sendTextSchema>): Promise<ActionResult> {
  await requireUser();
  const parsed = sendTextSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Write a message." };
  const { leadId, body } = parsed.data;

  const found = await leadCompanyCode(leadId);
  if (!found) return { ok: false, error: "Lead not found." };
  const cfg = whatsAppConfig(found.code);
  if (!cfg) return { ok: false, error: "WhatsApp isn't connected for this company yet." };

  try {
    await sendText(cfg, { to: found.phone, body });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not send the message." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("log_lead_activity", {
    p_lead: leadId,
    p_kind: "whatsapp",
    p_body: body,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/crm/leads/${leadId}`);
  return { ok: true };
}
