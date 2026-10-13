"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { activeCompanyId, requireAdmin, type SessionUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { generateApiKey } from "@/lib/api-keys";
import { PIPELINE_KINDS } from "@/lib/constants";
import type { ActionResult, AiProvider, PipelineKind } from "@/lib/types/crm";

/**
 * Company configuration: pipelines, stages, reasons, sources, automation
 * rules, AI agents, outcome rules and integrations.
 *
 * Everything except creating an integration uses the caller's own client,
 * so the admin RLS policies (can_admin_company) are the final word; the
 * checks here give clear errors and keep cross-company references out
 * (a pool, agent, source or pipeline of another company).
 */

const uuid = z.string().uuid();
const optionalUuid = z
  .string()
  .uuid()
  .nullable()
  .optional()
  .or(z.literal(""))
  .transform((v) => (v ? v : null));
const code = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]+$/, "Code: lowercase letters, digits and underscore only")
  .max(60);

const PROVIDERS = [
  "rootle",
  "qcall",
  "mcubes",
  "cloud_connect",
  "own_chatbot",
  "own_whatsapp",
  "internal",
  "other",
] as const satisfies readonly AiProvider[];
const providerSchema = z.enum(PROVIDERS);
const pipelineKindSchema = z.enum(PIPELINE_KINDS as [PipelineKind, ...PipelineKind[]]);
const temperatureSchema = z.enum(["hot", "warm", "cold"]);
const SOURCE_CHANNELS = [
  "telephony",
  "whatsapp",
  "chatbot",
  "digital",
  "portal",
  "oem",
  "offline",
  "referral",
  "event",
  "import",
  "other",
] as const;

type Err = { ok: false; error: string };

function invalid(e: z.ZodError): Err {
  return { ok: false, error: e.issues[0]?.message ?? "Check the form." };
}

function dbError(error: { message: string; code?: string } | null, dup = "That already exists."): Err {
  if (error?.code === "23505") return { ok: false, error: dup };
  if (error?.code === "42501") return { ok: false, error: "You are not allowed to change this." };
  return { ok: false, error: error?.message ?? "Something went wrong." };
}

function done<T>(path: string, data?: T): ActionResult<T> {
  revalidatePath(path);
  // Pipelines, stages and sources label every lead screen.
  revalidatePath("/crm", "layout");
  return { ok: true, data };
}

async function workingCompany(s: SessionUser): Promise<string | null> {
  return s.profile.role === "group_admin" ? activeCompanyId(s) : s.profile.company_id;
}

type Sb = Awaited<ReturnType<typeof createClient>>;

/** An AI agent usable by `companyId`: group-wide or the company's own. */
async function agentUsable(sb: Sb, agentId: string, companyId: string): Promise<boolean> {
  const { data } = await sb.from("ai_agents").select("company_id").eq("id", agentId).maybeSingle();
  return !!data && (data.company_id === null || data.company_id === companyId);
}

async function belongsTo(sb: Sb, table: string, id: string, companyId: string): Promise<boolean> {
  const { data } = await sb.from(table).select("company_id").eq("id", id).maybeSingle();
  return !!data && data.company_id === companyId;
}

// =====================================================================
// Pipelines
// =====================================================================
const pipelineSchema = z.object({
  id: uuid,
  default_ai_agent_id: optionalUuid,
  first_response_minutes: z.coerce.number().int().min(0).max(10080),
  max_attempts: z.coerce.number().int().min(1).max(50),
  retry_minutes: z.coerce.number().int().min(1).max(43200),
  exhausted_stage_name: z.string().trim().min(1, "Exhausted stage is required").max(80),
  exhausted_reason_label: z.string().trim().min(1, "Exhausted reason is required").max(120),
  active: z.boolean(),
});

export async function updatePipeline(input: z.input<typeof pipelineSchema>): Promise<ActionResult> {
  await requireAdmin();
  const parsed = pipelineSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { id, ...p } = parsed.data;
  const sb = await createClient();
  const { data: pipe } = await sb.from("pipelines").select("company_id").eq("id", id).maybeSingle();
  if (!pipe) return { ok: false, error: "Pipeline not found." };
  if (p.default_ai_agent_id && !(await agentUsable(sb, p.default_ai_agent_id, pipe.company_id))) {
    return { ok: false, error: "That AI agent is not available to this company." };
  }
  const { error, count } = await sb.from("pipelines").update(p, { count: "exact" }).eq("id", id);
  if (error) return dbError(error);
  if (!count) return { ok: false, error: "Pipeline not found." };
  return done("/crm/settings/pipelines");
}

// =====================================================================
// Stages
// =====================================================================
const stageFields = {
  name: z.string().trim().min(1, "Stage name is required").max(80),
  category: z.enum(["open", "won", "lost", "junk"]),
  is_handoff: z.boolean(),
};

export async function updateStage(input: {
  id: string;
  name: string;
  category: string;
  is_handoff: boolean;
}): Promise<ActionResult> {
  await requireAdmin();
  const parsed = z.object({ id: uuid, ...stageFields }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { id, ...p } = parsed.data;
  const sb = await createClient();
  const { error, count } = await sb.from("stages").update(p, { count: "exact" }).eq("id", id);
  if (error) return dbError(error, "This pipeline already has a stage with that name.");
  if (!count) return { ok: false, error: "Stage not found." };
  return done("/crm/settings/pipelines");
}

export async function addStage(input: {
  pipeline_id: string;
  name: string;
  category: string;
  is_handoff: boolean;
}): Promise<ActionResult> {
  await requireAdmin();
  const parsed = z.object({ pipeline_id: uuid, ...stageFields }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const sb = await createClient();
  const { data: last } = await sb
    .from("stages")
    .select("sort")
    .eq("pipeline_id", parsed.data.pipeline_id)
    .order("sort", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { error } = await sb.from("stages").insert({ ...parsed.data, sort: (last?.sort ?? 0) + 10 });
  if (error) return dbError(error, "This pipeline already has a stage with that name.");
  return done("/crm/settings/pipelines");
}

/** Swaps a stage with its neighbour above or below. */
export async function reorderStage(input: { id: string; direction: "up" | "down" }): Promise<ActionResult> {
  await requireAdmin();
  const parsed = z.object({ id: uuid, direction: z.enum(["up", "down"]) }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const sb = await createClient();
  const { data: stage } = await sb.from("stages").select("pipeline_id").eq("id", parsed.data.id).maybeSingle();
  if (!stage) return { ok: false, error: "Stage not found." };
  const { data: rows } = await sb
    .from("stages")
    .select("id, sort")
    .eq("pipeline_id", stage.pipeline_id)
    .order("sort")
    .order("name");
  const list = (rows ?? []) as { id: string; sort: number }[];
  const i = list.findIndex((r) => r.id === parsed.data.id);
  const j = parsed.data.direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return { ok: true };

  // Renumber in steps of 10 so equal sorts can't make the swap a no-op.
  const order = list.map((r) => r.id);
  [order[i], order[j]] = [order[j], order[i]];
  const current = new Map(list.map((r) => [r.id, r.sort]));
  for (let k = 0; k < order.length; k++) {
    const want = (k + 1) * 10;
    if (current.get(order[k]) === want) continue;
    const { error } = await sb.from("stages").update({ sort: want }).eq("id", order[k]);
    if (error) return dbError(error);
  }
  return done("/crm/settings/pipelines");
}

export async function deleteStage(id: string): Promise<ActionResult> {
  await requireAdmin();
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid stage." };
  const sb = await createClient();
  const { error, count } = await sb.from("stages").delete({ count: "exact" }).eq("id", id);
  if (error) {
    if (error.code === "23503") return { ok: false, error: "Stage has leads; move them first." };
    return dbError(error);
  }
  if (!count) return { ok: false, error: "Stage not found." };
  return done("/crm/settings/pipelines");
}

// =====================================================================
// Stage reasons
// =====================================================================
export async function addReason(input: { stage_id: string; label: string }): Promise<ActionResult> {
  await requireAdmin();
  const parsed = z
    .object({ stage_id: uuid, label: z.string().trim().min(1, "Enter a reason").max(120) })
    .safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const sb = await createClient();
  const { data: last } = await sb
    .from("stage_reasons")
    .select("sort")
    .eq("stage_id", parsed.data.stage_id)
    .order("sort", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { error } = await sb.from("stage_reasons").insert({ ...parsed.data, sort: (last?.sort ?? 0) + 10 });
  if (error) return dbError(error, "This stage already has that reason.");
  return done("/crm/settings/pipelines");
}

export async function setReasonActive(input: { id: string; active: boolean }): Promise<ActionResult> {
  await requireAdmin();
  const parsed = z.object({ id: uuid, active: z.boolean() }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const sb = await createClient();
  const { error, count } = await sb
    .from("stage_reasons")
    .update({ active: parsed.data.active }, { count: "exact" })
    .eq("id", parsed.data.id);
  if (error) return dbError(error);
  if (!count) return { ok: false, error: "Reason not found." };
  return done("/crm/settings/pipelines");
}

// =====================================================================
// Lead sources
// =====================================================================
const sourceEditable = {
  name: z.string().trim().min(1, "Enter a name").max(80),
  channel: z.enum(SOURCE_CHANNELS),
};

export async function createSource(input: { code: string; name: string; channel: string }): Promise<ActionResult> {
  const s = await requireAdmin();
  const parsed = z.object({ code, ...sourceEditable }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const companyId = await workingCompany(s);
  if (!companyId) return { ok: false, error: "Pick a company in the sidebar." };
  const sb = await createClient();
  const { data: last } = await sb
    .from("lead_sources")
    .select("sort")
    .eq("company_id", companyId)
    .order("sort", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { error } = await sb
    .from("lead_sources")
    .insert({ ...parsed.data, company_id: companyId, sort: (last?.sort ?? 0) + 10 });
  if (error) return dbError(error, "A source with that code or name already exists.");
  return done("/crm/settings/sources");
}

/** Name, channel, active and sort. The code is fixed: integrations send it. */
export async function updateSource(input: {
  id: string;
  name: string;
  channel: string;
  active: boolean;
  sort: number;
}): Promise<ActionResult> {
  await requireAdmin();
  const parsed = z
    .object({ id: uuid, ...sourceEditable, active: z.boolean(), sort: z.coerce.number().int().min(0).max(100000) })
    .safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { id, ...p } = parsed.data;
  const sb = await createClient();
  const { error, count } = await sb.from("lead_sources").update(p, { count: "exact" }).eq("id", id);
  if (error) return dbError(error, "A source with that name already exists.");
  if (!count) return { ok: false, error: "Source not found." };
  return done("/crm/settings/sources");
}

// =====================================================================
// Automation rules
// =====================================================================
const idList = z.array(uuid).max(200);
const strList = z.array(z.string().trim().min(1).max(120)).max(200);

const conditionsSchema = z
  .object({
    pipeline_kinds: z.array(pipelineKindSchema).max(20),
    source_codes: z.array(code).max(200),
    temperatures: z.array(temperatureSchema).max(3),
    stage_names: strList,
    branch_ids: idList,
    model_ids: idList,
  })
  .partial()
  .strict();

const TASK_KINDS = ["call", "whatsapp", "visit", "test_drive", "other"] as const;

const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("assign_pool"), pool_id: uuid }).strict(),
  z.object({ type: z.literal("assign_ai_agent"), ai_agent_id: uuid }).strict(),
  z.object({ type: z.literal("set_temperature"), value: temperatureSchema }).strict(),
  z
    .object({
      type: z.literal("create_task"),
      title: z.string().trim().min(1, "Task title is required").max(200),
      kind: z.enum(TASK_KINDS),
      due_minutes: z.coerce.number().int().min(0).max(525600),
    })
    .strict(),
  z.object({ type: z.literal("handoff"), reason: z.string().trim().min(1, "Handoff reason is required").max(200) }).strict(),
  z.object({ type: z.literal("notify_owner"), title: z.string().trim().min(1, "Notification title is required").max(200) }).strict(),
]);

export type AutomationAction = z.infer<typeof actionSchema>;

const ruleSchema = z.object({
  id: uuid.optional(),
  name: z.string().trim().min(2, "Give the rule a name").max(120),
  trigger: z.enum(["lead_created", "stage_changed", "handoff"]),
  conditions: conditionsSchema,
  actions: z.array(actionSchema).min(1, "Add at least one action").max(20),
  active: z.boolean(),
  sort: z.coerce.number().int().min(0).max(100000),
});

export type AutomationRuleInput = z.input<typeof ruleSchema>;

export async function saveAutomationRule(input: AutomationRuleInput): Promise<ActionResult> {
  const s = await requireAdmin();
  const parsed = ruleSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const r = parsed.data;
  const sb = await createClient();

  let companyId: string | null;
  if (r.id) {
    const { data } = await sb.from("automation_rules").select("company_id").eq("id", r.id).maybeSingle();
    if (!data) return { ok: false, error: "Rule not found." };
    companyId = data.company_id;
  } else {
    companyId = await workingCompany(s);
  }
  if (!companyId) return { ok: false, error: "Pick a company in the sidebar." };

  // Drop empty condition lists: a listed key must match, so [] would never fire.
  const conditions = Object.fromEntries(
    Object.entries(r.conditions).filter(([, v]) => Array.isArray(v) && v.length > 0)
  );

  for (const id of r.conditions.branch_ids ?? []) {
    if (!(await belongsTo(sb, "branches", id, companyId))) return { ok: false, error: "A branch is not in this company." };
  }
  for (const a of r.actions) {
    if (a.type === "assign_pool" && !(await belongsTo(sb, "assignment_pools", a.pool_id, companyId))) {
      return { ok: false, error: "That pool is not in this company." };
    }
    if (a.type === "assign_ai_agent" && !(await agentUsable(sb, a.ai_agent_id, companyId))) {
      return { ok: false, error: "That AI agent is not available to this company." };
    }
  }

  const row = {
    name: r.name,
    trigger: r.trigger,
    conditions,
    actions: r.actions,
    active: r.active,
    sort: r.sort,
  };
  const { error, count } = r.id
    ? await sb.from("automation_rules").update(row, { count: "exact" }).eq("id", r.id)
    : await sb.from("automation_rules").insert({ ...row, company_id: companyId }, { count: "exact" });
  if (error) return dbError(error);
  if (!count) return { ok: false, error: "Rule not found." };
  return done("/crm/settings/automation");
}

export async function setAutomationRuleActive(input: { id: string; active: boolean }): Promise<ActionResult> {
  await requireAdmin();
  const parsed = z.object({ id: uuid, active: z.boolean() }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const sb = await createClient();
  const { error, count } = await sb
    .from("automation_rules")
    .update({ active: parsed.data.active }, { count: "exact" })
    .eq("id", parsed.data.id);
  if (error) return dbError(error);
  if (!count) return { ok: false, error: "Rule not found." };
  return done("/crm/settings/automation");
}

export async function deleteAutomationRule(id: string): Promise<ActionResult> {
  await requireAdmin();
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid rule." };
  const sb = await createClient();
  const { error, count } = await sb.from("automation_rules").delete({ count: "exact" }).eq("id", id);
  if (error) return dbError(error);
  if (!count) return { ok: false, error: "Rule not found." };
  return done("/crm/settings/automation");
}

// =====================================================================
// AI agents
// =====================================================================
const agentSchema = z.object({
  id: uuid.optional(),
  group_wide: z.boolean(),
  name: z.string().trim().min(2, "Give the agent a name").max(80),
  provider: providerSchema,
  kind: z.enum(["ai_caller", "ai_chatbot"]),
  active: z.boolean(),
});

export async function saveAiAgent(input: z.input<typeof agentSchema>): Promise<ActionResult> {
  const s = await requireAdmin();
  const parsed = agentSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const a = parsed.data;
  const isGroup = s.profile.role === "group_admin";
  const sb = await createClient();
  const row = { name: a.name, provider: a.provider, kind: a.kind, active: a.active };

  if (a.id) {
    const { data } = await sb.from("ai_agents").select("company_id").eq("id", a.id).maybeSingle();
    if (!data) return { ok: false, error: "Agent not found." };
    if (data.company_id === null && !isGroup) {
      return { ok: false, error: "Group-wide agents are managed by the group admin." };
    }
    const { error, count } = await sb.from("ai_agents").update(row, { count: "exact" }).eq("id", a.id);
    if (error) return dbError(error);
    if (!count) return { ok: false, error: "Agent not found." };
    return done("/crm/settings/ai");
  }

  let companyId: string | null = null;
  if (a.group_wide) {
    if (!isGroup) return { ok: false, error: "Only the group admin adds group-wide agents." };
  } else {
    companyId = await workingCompany(s);
    if (!companyId) return { ok: false, error: "Pick a company in the sidebar." };
  }
  const { error } = await sb.from("ai_agents").insert({ ...row, company_id: companyId });
  if (error) return dbError(error);
  return done("/crm/settings/ai");
}

// =====================================================================
// Outcome rules (disposition_rules)
// =====================================================================
const dispositionSchema = z.object({
  id: uuid.optional(),
  group_default: z.boolean(),
  code,
  label: z.string().trim().min(1, "Enter a label").max(120),
  pipeline_id: optionalUuid,
  provider: providerSchema.nullable().optional().or(z.literal("")).transform((v) => (v ? v : null)),
  target_stage_name: z.string().trim().max(80).optional().transform((v) => (v ? v : null)),
  reason_label: z.string().trim().max(120).optional().transform((v) => (v ? v : null)),
  set_temperature: temperatureSchema.nullable().optional().or(z.literal("")).transform((v) => (v ? v : null)),
  followup_minutes: z
    // "" and null first: coercing them would give 0.
    .union([z.literal(""), z.null(), z.coerce.number().int().min(0).max(525600)])
    .optional()
    .transform((v) => (v === "" || v === undefined ? null : v)),
  counts_as_attempt: z.boolean(),
  handoff: z.boolean(),
  mark_dnd: z.boolean(),
});

export type DispositionInput = z.input<typeof dispositionSchema>;

export async function saveDispositionRule(input: DispositionInput): Promise<ActionResult> {
  const s = await requireAdmin();
  const parsed = dispositionSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { id, group_default, ...r } = parsed.data;
  const isGroup = s.profile.role === "group_admin";
  const sb = await createClient();

  let companyId: string | null;
  if (id) {
    const { data } = await sb.from("disposition_rules").select("company_id").eq("id", id).maybeSingle();
    if (!data) return { ok: false, error: "Rule not found." };
    companyId = data.company_id;
  } else if (group_default) {
    companyId = null;
  } else {
    companyId = await workingCompany(s);
    if (!companyId) return { ok: false, error: "Pick a company in the sidebar." };
  }

  if (companyId === null) {
    if (!isGroup) return { ok: false, error: "Group defaults are managed by the group admin." };
    // A pipeline belongs to one company, so a group default can't name one.
    r.pipeline_id = null;
  } else if (r.pipeline_id && !(await belongsTo(sb, "pipelines", r.pipeline_id, companyId))) {
    return { ok: false, error: "That pipeline is not in this company." };
  }

  const dup = "A rule for this code, pipeline and provider already exists.";
  const { error, count } = id
    ? await sb.from("disposition_rules").update(r, { count: "exact" }).eq("id", id)
    : await sb.from("disposition_rules").insert({ ...r, company_id: companyId }, { count: "exact" });
  if (error) return dbError(error, dup);
  if (!count) return { ok: false, error: "Rule not found." };
  return done("/crm/settings/ai");
}

export async function deleteDispositionRule(id: string): Promise<ActionResult> {
  const s = await requireAdmin();
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid rule." };
  const sb = await createClient();
  const { data } = await sb.from("disposition_rules").select("company_id").eq("id", id).maybeSingle();
  if (!data) return { ok: false, error: "Rule not found." };
  if (data.company_id === null && s.profile.role !== "group_admin") {
    return { ok: false, error: "Group defaults are managed by the group admin." };
  }
  const { error, count } = await sb.from("disposition_rules").delete({ count: "exact" }).eq("id", id);
  if (error) return dbError(error);
  if (!count) return { ok: false, error: "Rule not found." };
  return done("/crm/settings/ai");
}

// =====================================================================
// Integrations
// =====================================================================
const integrationSchema = z.object({
  name: z.string().trim().min(2, "Give the integration a name").max(80),
  provider: providerSchema,
  purpose: z.enum(["intake", "ai_outcome"]),
  default_source_id: optionalUuid,
  default_pipeline_kind: pipelineKindSchema.nullable().optional().or(z.literal("")).transform((v) => (v ? v : null)),
  ai_agent_id: optionalUuid,
});

/**
 * Creates an integration and its API key. There is no insert policy on
 * integrations (the hash must come from the server), so this uses the
 * service-role client -- after requireAdmin() and a check that the caller
 * administers the company. The plain key is returned once and never stored.
 */
export async function createIntegration(
  input: z.input<typeof integrationSchema>
): Promise<ActionResult<{ key: string; name: string }>> {
  const s = await requireAdmin();
  const parsed = integrationSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const p = parsed.data;

  const companyId = await workingCompany(s);
  if (!companyId) return { ok: false, error: "Pick a company in the sidebar." };
  if (s.profile.role !== "group_admin" && s.profile.company_id !== companyId) {
    return { ok: false, error: "You can only add integrations to your own company." };
  }

  try {
    const admin = createAdminClient();
    if (p.default_source_id) {
      const { data } = await admin.from("lead_sources").select("company_id").eq("id", p.default_source_id).maybeSingle();
      if (!data || data.company_id !== companyId) return { ok: false, error: "That source is not in this company." };
    }
    if (p.ai_agent_id) {
      const { data } = await admin.from("ai_agents").select("company_id").eq("id", p.ai_agent_id).maybeSingle();
      if (!data || (data.company_id !== null && data.company_id !== companyId)) {
        return { ok: false, error: "That AI agent is not available to this company." };
      }
    }

    const { key, hash, prefix } = generateApiKey();
    const { error } = await admin.from("integrations").insert({
      company_id: companyId,
      name: p.name,
      provider: p.provider,
      purpose: p.purpose,
      api_key_hash: hash,
      key_prefix: prefix,
      default_source_id: p.default_source_id,
      default_pipeline_kind: p.default_pipeline_kind,
      ai_agent_id: p.ai_agent_id,
      active: true,
    });
    if (error) return dbError(error, "An integration with that name already exists.");
    revalidatePath("/crm/settings/integrations");
    return { ok: true, data: { key, name: p.name } };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not create the integration." };
  }
}

/** Revoke (or re-enable) a key. The update policy lets admins do this directly. */
export async function setIntegrationActive(input: { id: string; active: boolean }): Promise<ActionResult> {
  await requireAdmin();
  const parsed = z.object({ id: uuid, active: z.boolean() }).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const sb = await createClient();
  const { error, count } = await sb
    .from("integrations")
    .update({ active: parsed.data.active }, { count: "exact" })
    .eq("id", parsed.data.id);
  if (error) return dbError(error);
  if (!count) return { ok: false, error: "Integration not found." };
  revalidatePath("/crm/settings/integrations");
  return { ok: true };
}
