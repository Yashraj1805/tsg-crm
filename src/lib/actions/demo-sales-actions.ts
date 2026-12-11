"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { readDealFilters, SALES_DEMO_PATH } from "@/lib/demo-deal-views";
import { requireUser } from "@/lib/auth";
import { DEMO_SALES_OWNERS, SALES_CURRENCIES, type DemoDealActivity } from "@/lib/demo-sales";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types/crm";

const uuid = z.string().uuid();
const name = z.string().trim().min(1, "Enter a name.").max(120);
const optionalText = z.string().trim().max(100).transform((value) => value || null);
const optionalId = z.union([uuid, z.literal("")]).transform((value) => value || null);
const stage = z.enum(["new", "qualified", "proposal", "won", "lost"]);
const id = uuid.optional();
const recordSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("account"), id, name, industry: optionalText }),
  z.object({
    kind: z.literal("contact"), id, name, account_id: optionalId, job_title: optionalText,
    email: z.union([z.string().trim().max(254).email(), z.literal("")]).transform((value) => value || null),
  }),
  z.object({
    kind: z.literal("deal"), id, title: name, account_id: optionalId, contact_id: optionalId,
    stage, pipeline_id: optionalId.default(""), pipeline_stage_id: optionalId.default(""),
    lost_reason: z.string().trim().max(300).default("").transform((value) => value || null),
    currency: z.enum(SALES_CURRENCIES),
    owner_key: z.string().refine((value) => value === "" || Object.hasOwn(DEMO_SALES_OWNERS, value), "Select a demo owner.")
      .transform((value) => value || null).optional(),
    amount: z.string().regex(/^(?:\d{1,10}(?:\.\d{1,2})?)?$/, "Enter an amount with up to two decimal places.")
      .transform((value) => value === "" ? null : Number(value)),
    expected_close: z.union([z.string().date(), z.literal("")]).transform((value) => value || null),
  }),
]);

const path = SALES_DEMO_PATH;
const enquiriesPath = "/crm/sales-demo/enquiries";
const tasksPath = "/crm/sales-demo/tasks";
const dashboardPath = "/crm/sales-demo/dashboard";
const tables = { account: "demo_sales_accounts", contact: "demo_sales_contacts", deal: "demo_sales_deals" } as const;
const activityColumns = "id,kind,body,due_on,created_at,completed_at";
const activityPageSize = 25;
const activityCursor = z.object({ created_at: z.string().datetime({ offset: true }), id: uuid }).optional();
const activityInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("note"), body: z.string().trim().min(1, "Write a note.").max(2000) }),
  z.object({
    kind: z.literal("task"), body: z.string().trim().min(1, "Enter a task.").max(160),
    due_on: z.string().date("Choose a due date."),
  }),
]);

async function currentWorkspace() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase.from("demo_sales_workspaces").select("id").eq("owner_id", user.id).maybeSingle();
  return { supabase, workspace: data?.id as string | undefined };
}

export async function openSalesDemo(): Promise<ActionResult> {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_demo_sales_workspace");
  if (error) return { ok: false, error: "Could not open the demo workspace. Try again." };
  revalidatePath(path);
  revalidatePath(dashboardPath);
  return { ok: true };
}

export async function saveDemoDealView(input: unknown): Promise<ActionResult> {
  const { supabase, workspace } = await currentWorkspace();
  if (!workspace) return { ok: false, error: "Open your demo workspace first." };
  const parsed = z.object({
    name: z.string().trim().min(1).max(60),
    layout: z.enum(["board", "list"]),
    filters: z.record(z.unknown()),
  }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Enter a view name with up to 60 characters." };

  const { name, layout } = parsed.data;
  const filters = readDealFilters(parsed.data.filters);
  const { error } = await supabase.from("demo_sales_saved_views").insert({
    workspace_id: workspace, name, layout, q: filters.q, stage: filters.pipeline ? null : filters.stage,
    pipeline_id: filters.pipeline, pipeline_stage_id: filters.pipeline ? filters.stage : null,
    owner_filter: filters.owner, follow_up: filters.followUp,
  });
  if (error?.code === "23505") return { ok: false, error: "A saved view already uses that name." };
  if (error) return { ok: false, error: "Could not save this view. Try again." };
  revalidatePath(SALES_DEMO_PATH);
  return { ok: true };
}

export async function removeDemoDealView(viewId: string): Promise<ActionResult> {
  const { supabase, workspace } = await currentWorkspace();
  if (!workspace || !uuid.safeParse(viewId).success) return { ok: false, error: "Choose a saved view." };
  const { data, error } = await supabase.from("demo_sales_saved_views").delete()
    .eq("workspace_id", workspace).eq("id", viewId).select("id").maybeSingle();
  if (error || !data) return { ok: false, error: "Could not remove this view." };
  revalidatePath(SALES_DEMO_PATH);
  return { ok: true };
}

export async function loadDemoSalesEnquiries(): Promise<ActionResult> {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.rpc("seed_demo_sales_enquiries");
  if (error) return { ok: false, error: "Could not load the sample enquiries. Open your workspace and try again." };
  revalidatePath(enquiriesPath);
  revalidatePath(path);
  return { ok: true };
}

export async function convertDemoSalesEnquiry(enquiryId: string): Promise<ActionResult<{ dealId: string }>> {
  await requireUser();
  if (!uuid.safeParse(enquiryId).success) return { ok: false, error: "Choose a valid enquiry." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("convert_demo_sales_enquiry", { p_enquiry: enquiryId });
  if (error || typeof data !== "string") return { ok: false, error: "Could not convert this enquiry. Try again." };

  revalidatePath(enquiriesPath);
  revalidatePath(path);
  revalidatePath(dashboardPath);
  return { ok: true, data: { dealId: data } };
}

export async function saveDemoSalesRecord(input: unknown): Promise<ActionResult> {
  const { supabase, workspace } = await currentWorkspace();
  if (!workspace) return { ok: false, error: "Open your demo workspace first." };
  const parsed = recordSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the fields and try again." };
  if (parsed.data.kind === "deal" && !parsed.data.account_id && !parsed.data.contact_id) {
    return { ok: false, error: "Choose an account or an individual contact." };
  }
  const { kind, id: recordId, ...fields } = parsed.data;
  const table = supabase.from(tables[kind]);
  const query = recordId
    ? table.update(fields).eq("id", recordId).eq("workspace_id", workspace)
    : table.insert({ ...fields, workspace_id: workspace });
  const { data, error } = await query.select("id").maybeSingle();
  if (error?.message.includes("Enter a reason before marking a deal Lost")) return { ok: false, error: error.message };
  if (error?.code === "23503") {
    return { ok: false, error: kind === "contact" ? "Update the contact's linked deals before changing its account." : "Select a valid account and contact." };
  }
  if (error || !data) return { ok: false, error: "Could not save the record. Check the fields and try again." };
  revalidatePath(path);
  if (kind === "deal") {
    revalidatePath(tasksPath);
    revalidatePath(dashboardPath);
  }
  return { ok: true };
}

export async function moveDemoDeal(dealId: string, target: unknown): Promise<ActionResult> {
  const { supabase, workspace } = await currentWorkspace();
  const parsed = z.object({ stage, pipeline_stage_id: uuid.nullable() }).safeParse(target);
  if (!workspace || !uuid.safeParse(dealId).success || !parsed.success) {
    return { ok: false, error: "Choose a valid deal and stage." };
  }
  const { data, error } = await supabase.from("demo_sales_deals").update(parsed.data)
    .eq("id", dealId).eq("workspace_id", workspace).select("id").maybeSingle();
  if (error?.message.includes("Enter a reason before marking a deal Lost")) return { ok: false, error: error.message };
  if (error || !data) return { ok: false, error: "Could not move the deal. Try again." };
  revalidatePath(path);
  revalidatePath(dashboardPath);
  return { ok: true };
}

export async function addDemoPipeline(input: unknown): Promise<ActionResult> {
  const { supabase, workspace } = await currentWorkspace();
  const parsed = z.string().trim().min(1).max(60).safeParse(input);
  if (!workspace || !parsed.success) return { ok: false, error: "Enter a pipeline name with up to 60 characters." };
  if (parsed.data.toLowerCase() === "sales") return { ok: false, error: "Sales is the built-in pipeline. Choose a different name." };
  const { error } = await supabase.from("demo_sales_pipelines").insert({ workspace_id: workspace, name: parsed.data });
  if (error) return { ok: false, error: error.code === "23505" ? "That pipeline already exists." : "Could not add the pipeline." };
  revalidatePath(`${path}/pipelines`);
  revalidatePath(path);
  return { ok: true };
}

export async function addDemoPipelineStage(input: unknown): Promise<ActionResult> {
  const { supabase, workspace } = await currentWorkspace();
  const parsed = z.object({
    pipeline_id: uuid,
    name: z.string().trim().min(1).max(60),
    outcome: z.enum(["new", "won", "lost"]),
    position: z.coerce.number().int().min(1).max(100),
  }).safeParse(input);
  if (!workspace || !parsed.success) return { ok: false, error: "Enter a stage name, type and position from 1 to 100." };
  const { error } = await supabase.from("demo_sales_pipeline_stages").insert({ workspace_id: workspace, ...parsed.data });
  if (error) return { ok: false, error: error.code === "23505" ? "That stage already exists in this pipeline." : "Could not add the stage." };
  revalidatePath(`${path}/pipelines`);
  revalidatePath(path);
  return { ok: true };
}

export async function listDemoDealActivity(dealId: string, before?: unknown): Promise<ActionResult<{ entries: DemoDealActivity[]; hasMore: boolean }>> {
  const { supabase, workspace } = await currentWorkspace();
  if (!workspace || !uuid.safeParse(dealId).success) return { ok: false, error: "Choose a valid deal." };
  const cursor = activityCursor.safeParse(before);
  if (!cursor.success) return { ok: false, error: "Could not load older activity." };
  let query = supabase.from("demo_sales_deal_activity").select(activityColumns)
    .eq("workspace_id", workspace).eq("deal_id", dealId)
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(activityPageSize + 1);
  if (cursor.data) {
    const { created_at, id } = cursor.data;
    query = query.or(`created_at.lt.${created_at},and(created_at.eq.${created_at},id.lt.${id})`);
  }
  const { data, error } = await query;
  if (error) return { ok: false, error: "Could not load the activity timeline." };
  return { ok: true, data: { entries: data.slice(0, activityPageSize) as DemoDealActivity[], hasMore: data.length > activityPageSize } };
}

export async function addDemoDealActivity(dealId: string, input: unknown): Promise<ActionResult<DemoDealActivity>> {
  const { supabase, workspace } = await currentWorkspace();
  if (!workspace || !uuid.safeParse(dealId).success) return { ok: false, error: "Choose a valid deal." };
  const parsed = activityInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the activity details." };
  const { data, error } = await supabase.from("demo_sales_deal_activity")
    .insert({ ...parsed.data, deal_id: dealId, workspace_id: workspace }).select(activityColumns).single();
  if (error || !data) return { ok: false, error: "Could not add the activity. Try again." };
  revalidatePath(path);
  if (parsed.data.kind === "task") {
    revalidatePath(tasksPath);
    revalidatePath(dashboardPath);
  }
  return { ok: true, data: data as DemoDealActivity };
}

export async function completeDemoFollowUp(dealId: string, entryId: string): Promise<ActionResult<DemoDealActivity>> {
  const { supabase, workspace } = await currentWorkspace();
  if (!workspace || !uuid.safeParse(dealId).success || !uuid.safeParse(entryId).success) {
    return { ok: false, error: "Choose a valid follow-up task." };
  }
  const scoped = () => supabase.from("demo_sales_deal_activity");
  const { data, error } = await scoped().update({ completed_at: new Date().toISOString() })
    .eq("workspace_id", workspace).eq("deal_id", dealId).eq("id", entryId).eq("kind", "task")
    .is("completed_at", null).select(activityColumns).maybeSingle();
  if (error) return { ok: false, error: "Could not complete the task. Try again." };
  if (!data) {
    const done = await scoped().select(activityColumns).eq("workspace_id", workspace).eq("deal_id", dealId)
      .eq("id", entryId).eq("kind", "task").not("completed_at", "is", null).maybeSingle();
    if (!done.data || done.error) return { ok: false, error: "Could not find the follow-up task." };
    revalidatePath(tasksPath);
    revalidatePath(dashboardPath);
    return { ok: true, data: done.data as DemoDealActivity };
  }
  revalidatePath(path);
  revalidatePath(tasksPath);
  revalidatePath(dashboardPath);
  return { ok: true, data: data as DemoDealActivity };
}
