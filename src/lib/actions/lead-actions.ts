"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { simulatedOutcome, SIMULATABLE_CODES } from "@/lib/ai-simulator";
import type { ActionResult } from "@/lib/types/crm";
import { embed } from "@/lib/utils";

const uuid = z.string().uuid();

function fail(error: { message: string } | null | undefined, fallback = "Something went wrong."): ActionResult {
  return { ok: false, error: error?.message ?? fallback };
}

function done(leadId?: string): ActionResult {
  if (leadId) revalidatePath(`/crm/leads/${leadId}`);
  revalidatePath("/crm", "layout");
  return { ok: true };
}

// ---------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------
const createSchema = z.object({
  company_id: uuid,
  pipeline_id: uuid,
  phone: z.string().trim().min(8, "Enter a phone number").max(20),
  name: z.string().trim().max(120).optional(),
  email: z.string().trim().email().max(200).optional().or(z.literal("")),
  city: z.string().trim().max(80).optional(),
  source_id: uuid.optional().or(z.literal("")),
  branch_id: uuid.optional().or(z.literal("")),
  model_id: uuid.optional().or(z.literal("")),
  registration_no: z.string().trim().max(20).optional(),
  temperature: z.enum(["hot", "warm", "cold"]).optional().or(z.literal("")),
  exchange_required: z.boolean().optional(),
  finance_required: z.boolean().optional(),
  test_drive_requested: z.boolean().optional(),
  remarks: z.string().trim().max(2000).optional(),
  keep_myself: z.boolean().optional(),
});

export type CreateLeadInput = z.input<typeof createSchema>;

export async function createLead(
  input: CreateLeadInput
): Promise<ActionResult<{ lead_id: string; lead_no: string; duplicate: boolean }>> {
  const s = await requireUser();
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const { keep_myself, ...p } = parsed.data;
  const payload = Object.fromEntries(Object.entries(p).filter(([, v]) => v !== "" && v !== undefined));
  if (keep_myself) payload.owner_id = s.id;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_or_merge_lead", { p: payload });
  if (error) return fail(error);
  revalidatePath("/crm", "layout");
  return { ok: true, data };
}

// ---------------------------------------------------------------------
// Work a lead
// ---------------------------------------------------------------------
export async function moveStage(input: {
  leadId: string;
  stageId: string;
  reasonId?: string | null;
  note?: string;
}): Promise<ActionResult> {
  await requireUser();
  if (!uuid.safeParse(input.leadId).success || !uuid.safeParse(input.stageId).success) {
    return { ok: false, error: "Invalid stage." };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("move_lead_stage", {
    p_lead: input.leadId,
    p_stage: input.stageId,
    p_reason: input.reasonId || null,
    p_note: input.note?.trim() || null,
  });
  return error ? fail(error) : done(input.leadId);
}

const activitySchema = z.object({
  leadId: uuid,
  kind: z.enum(["call", "whatsapp", "sms", "email", "note", "visit", "test_drive"]),
  outcome: z.string().max(80).optional(),
  body: z.string().max(4000).optional(),
  nextFollowupAt: z.string().datetime({ offset: true }).optional().or(z.literal("")),
  temperature: z.enum(["hot", "warm", "cold"]).optional().or(z.literal("")),
});

export async function logActivity(input: z.input<typeof activitySchema>): Promise<ActionResult> {
  await requireUser();
  const parsed = activitySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const a = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("log_lead_activity", {
    p_lead: a.leadId,
    p_kind: a.kind,
    p_outcome: a.outcome || null,
    p_body: a.body || null,
    p_next_followup: a.nextFollowupAt || null,
    p_temperature: a.temperature || null,
  });
  return error ? fail(error) : done(a.leadId);
}

export async function takeOver(leadId: string): Promise<ActionResult> {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.rpc("take_over_lead", { p_lead: leadId });
  return error ? fail(error) : done(leadId);
}

export async function releaseToAi(leadId: string, followupAt?: string): Promise<ActionResult> {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.rpc("release_lead_to_ai", {
    p_lead: leadId,
    p_followup: followupAt || null,
  });
  return error ? fail(error) : done(leadId);
}

export async function assignLead(leadId: string, ownerId: string): Promise<ActionResult> {
  await requireUser();
  if (!uuid.safeParse(ownerId).success) return { ok: false, error: "Pick a person." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("assign_lead", { p_lead: leadId, p_owner: ownerId });
  return error ? fail(error) : done(leadId);
}

const detailsSchema = z.object({
  interest_model_id: uuid.nullable().optional(),
  interest_variant: z.string().max(80).nullable().optional(),
  budget: z.number().nonnegative().max(1e9).nullable().optional(),
  exchange_required: z.boolean().nullable().optional(),
  finance_required: z.boolean().nullable().optional(),
  insurance_required: z.boolean().nullable().optional(),
  test_drive_requested: z.boolean().nullable().optional(),
  purchase_timeline: z.string().max(80).nullable().optional(),
  temperature: z.enum(["hot", "warm", "cold"]).nullable().optional(),
  branch_id: uuid.nullable().optional(),
  remarks: z.string().max(4000).nullable().optional(),
});

/** The plain details of a lead. Stage, owner and handler have their own actions. */
export async function updateLeadDetails(
  leadId: string,
  fields: z.input<typeof detailsSchema>
): Promise<ActionResult> {
  await requireUser();
  const parsed = detailsSchema.safeParse(fields);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("leads")
    .update(parsed.data, { count: "exact" })
    .eq("id", leadId);
  if (error) return fail(error);
  if (!count) return { ok: false, error: "Lead not found." };
  return done(leadId);
}

export async function updateCustomer(
  customerId: string,
  fields: { full_name?: string; email?: string; city?: string; alt_phone?: string; dnd?: boolean }
): Promise<ActionResult> {
  await requireUser();
  const parsed = z
    .object({
      full_name: z.string().trim().max(120).optional(),
      email: z.string().trim().email().max(200).optional().or(z.literal("")),
      city: z.string().trim().max(80).optional(),
      dnd: z.boolean().optional(),
    })
    .safeParse(fields);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const supabase = await createClient();
  const update = Object.fromEntries(
    Object.entries(parsed.data).map(([k, v]) => [k, v === "" ? null : v])
  );
  const { error, count } = await supabase.from("customers").update(update, { count: "exact" }).eq("id", customerId);
  if (error) return fail(error);
  if (!count) return { ok: false, error: "Customer not found." };
  revalidatePath("/crm", "layout");
  return { ok: true };
}

// ---------------------------------------------------------------------
// Tasks and notifications
// ---------------------------------------------------------------------
export async function addTask(input: {
  leadId: string;
  title: string;
  kind: string;
  dueAt: string;
}): Promise<ActionResult> {
  const s = await requireUser();
  const parsed = z
    .object({
      leadId: uuid,
      title: z.string().trim().min(1).max(200),
      kind: z.enum(["call", "whatsapp", "visit", "test_drive", "other"]),
      dueAt: z.string().datetime({ offset: true }),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "Give the task a title and a time." };
  const supabase = await createClient();
  const { data: lead } = await supabase.from("leads").select("company_id").eq("id", input.leadId).maybeSingle();
  if (!lead) return { ok: false, error: "Lead not found." };
  const { error } = await supabase.from("tasks").insert({
    company_id: lead.company_id,
    lead_id: parsed.data.leadId,
    title: parsed.data.title,
    kind: parsed.data.kind,
    due_at: parsed.data.dueAt,
    assignee_id: s.id,
    created_by: s.id,
    created_via: "human",
  });
  return error ? fail(error) : done(input.leadId);
}

export async function completeTask(taskId: string): Promise<ActionResult> {
  await requireUser();
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("tasks")
    .update({ status: "done", completed_at: new Date().toISOString() }, { count: "exact" })
    .eq("id", taskId)
    .eq("status", "open");
  if (error) return fail(error);
  if (!count) return { ok: false, error: "Task not found." };
  return done();
}

export async function markNotificationsRead(): Promise<void> {
  const s = await requireUser();
  const supabase = await createClient();
  await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("profile_id", s.id)
    .is("read_at", null);
}

// ---------------------------------------------------------------------
// Demo: simulate an AI call
// ---------------------------------------------------------------------

/**
 * Stand-in for Rootle / Qcall until they are connected: plays out a call
 * with the chosen result through the same apply_call_outcome the real
 * webhook uses. Only when DEMO_MODE=1, so it cannot run in production.
 */
export async function simulateAiCall(leadId: string, code: string): Promise<ActionResult<{ stage: string; handoff: boolean }>> {
  await requireUser();
  if (process.env.DEMO_MODE !== "1") return { ok: false, error: "The AI simulator is only available in demo mode." };
  if (!SIMULATABLE_CODES.includes(code)) return { ok: false, error: "Unknown outcome." };

  // Visibility check with the person's own client: RLS decides.
  const supabase = await createClient();
  const { data: lead } = await supabase
    .from("leads")
    .select("id, ai_agent_id, interest_model:vehicle_models(model), customer:customers(full_name)")
    .eq("id", leadId)
    .maybeSingle();
  if (!lead) return { ok: false, error: "Lead not found." };

  const model = embed<{ model: string }>(lead.interest_model)?.model ?? null;
  const name = embed<{ full_name: string | null }>(lead.customer)?.full_name ?? null;
  const { data, error } = await createAdminClient().rpc("apply_call_outcome", {
    p_lead: leadId,
    p_provider: "internal",
    p_ai_agent: lead.ai_agent_id,
    p: simulatedOutcome(code, { model, name }),
  });
  if (error) return fail(error);
  done(leadId);
  return { ok: true, data: { stage: data?.stage, handoff: data?.handoff } };
}
