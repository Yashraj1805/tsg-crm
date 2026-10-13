/** Row shapes for the CRM tables (see supabase/migrations/0001_core_schema.sql). */

export type AppRole =
  | "group_admin"
  | "company_admin"
  | "sales_manager"
  | "team_lead"
  | "sales_consultant"
  | "telecaller"
  | "service_advisor"
  | "technician"
  | "insurance_executive"
  | "finance_executive"
  | "evaluator"
  | "accounts"
  | "marketing"
  | "viewer";

export type ActorType = "human" | "ai_chatbot" | "ai_caller" | "automation" | "integration" | "system";
export type PipelineKind =
  | "new_car"
  | "used_car"
  | "finance"
  | "accessories"
  | "service"
  | "insurance"
  | "bodyshop"
  | "b2b"
  | "other";
export type StageCategory = "open" | "won" | "lost" | "junk";
export type Temperature = "hot" | "warm" | "cold";
export type ActivityKind =
  | "enquiry"
  | "call"
  | "whatsapp"
  | "sms"
  | "email"
  | "note"
  | "stage_change"
  | "assignment"
  | "handoff"
  | "ai_summary"
  | "task"
  | "visit"
  | "test_drive"
  | "system";
export type AiProvider =
  | "rootle"
  | "qcall"
  | "mcubes"
  | "cloud_connect"
  | "own_chatbot"
  | "own_whatsapp"
  | "internal"
  | "other";

export type Company = { id: string; code: string; name: string; brand: string | null; active: boolean };

export type Branch = { id: string; company_id: string; name: string; kind: string; city: string | null; active: boolean };

export type Profile = {
  id: string;
  username: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  role: AppRole;
  company_id: string | null;
  branch_id: string | null;
  manager_id: string | null;
  active: boolean;
  created_at: string;
};

export type Pipeline = {
  id: string;
  company_id: string;
  kind: PipelineKind;
  name: string;
  sort: number;
  active: boolean;
  default_ai_agent_id: string | null;
  first_response_minutes: number;
  max_attempts: number;
  retry_minutes: number;
  exhausted_stage_name: string;
  exhausted_reason_label: string;
};

export type Stage = {
  id: string;
  pipeline_id: string;
  name: string;
  category: StageCategory;
  sort: number;
  is_handoff: boolean;
};

export type StageReason = { id: string; stage_id: string; label: string; sort: number; active: boolean };

export type LeadSource = {
  id: string;
  company_id: string;
  code: string;
  name: string;
  channel: string;
  active: boolean;
  sort: number;
};

export type AiAgent = {
  id: string;
  company_id: string | null;
  name: string;
  provider: AiProvider;
  kind: "ai_chatbot" | "ai_caller";
  active: boolean;
};

export type VehicleModel = {
  id: string;
  company_id: string | null;
  make: string;
  model: string;
  segment: string | null;
  on_sale: boolean;
};

export type Customer = {
  id: string;
  full_name: string | null;
  phone: string;
  alt_phone: string | null;
  email: string | null;
  city: string | null;
  pincode: string | null;
  address: string | null;
  preferred_language: string | null;
  whatsapp_opt_in: boolean;
  dnd: boolean;
  created_at: string;
};

export type Vehicle = {
  id: string;
  customer_id: string | null;
  registration_no: string | null;
  vin: string | null;
  make: string | null;
  model: string | null;
  variant: string | null;
  fuel: string | null;
  mfg_year: number | null;
  odometer_km: number | null;
  last_service_date: string | null;
  next_service_due: string | null;
  insurance_expiry: string | null;
};

export type Lead = {
  id: string;
  lead_no: string;
  company_id: string;
  branch_id: string | null;
  pipeline_id: string;
  stage_id: string;
  stage_category: StageCategory;
  stage_reason_id: string | null;
  stage_changed_at: string;
  customer_id: string;
  vehicle_id: string | null;
  source_id: string | null;
  campaign: string | null;
  form_name: string | null;
  temperature: Temperature | null;
  score: number | null;
  interest_model_id: string | null;
  interest_variant: string | null;
  budget: number | null;
  exchange_required: boolean | null;
  finance_required: boolean | null;
  insurance_required: boolean | null;
  test_drive_requested: boolean | null;
  purchase_timeline: string | null;
  handler: ActorType;
  ai_agent_id: string | null;
  owner_id: string | null;
  needs_human: boolean;
  handoff_reason: string | null;
  handoff_at: string | null;
  attempts: number;
  enquiry_count: number;
  next_followup_at: string | null;
  last_activity_at: string | null;
  first_response_at: string | null;
  closed_at: string | null;
  ai_summary: string | null;
  remarks: string | null;
  created_via: ActorType;
  created_at: string;
};

export type Activity = {
  id: number;
  occurred_at: string;
  lead_id: string | null;
  kind: ActivityKind;
  direction: "inbound" | "outbound" | null;
  actor_type: ActorType;
  actor_id: string | null;
  ai_agent_id: string | null;
  provider: AiProvider | null;
  outcome: string | null;
  duration_sec: number | null;
  recording_url: string | null;
  transcript: string | null;
  summary: string | null;
  body: string | null;
  meta: Record<string, unknown>;
};

export type Task = {
  id: string;
  company_id: string;
  lead_id: string | null;
  title: string;
  kind: string;
  due_at: string;
  status: "open" | "done" | "cancelled";
  assignee_id: string | null;
  notes: string | null;
  created_via: ActorType;
  created_at: string;
  completed_at: string | null;
};

export type DispositionRule = {
  id: string;
  company_id: string | null;
  pipeline_id: string | null;
  provider: AiProvider | null;
  code: string;
  label: string;
  target_stage_name: string | null;
  reason_label: string | null;
  set_temperature: Temperature | null;
  followup_minutes: number | null;
  counts_as_attempt: boolean;
  handoff: boolean;
  mark_dnd: boolean;
};

export type AutomationRule = {
  id: string;
  company_id: string;
  name: string;
  trigger: "lead_created" | "stage_changed" | "handoff";
  conditions: Record<string, string[]>;
  actions: Record<string, unknown>[];
  active: boolean;
  sort: number;
};

export type Integration = {
  id: string;
  company_id: string;
  name: string;
  provider: AiProvider;
  purpose: "intake" | "ai_outcome";
  key_prefix: string;
  default_source_id: string | null;
  default_pipeline_kind: PipelineKind | null;
  ai_agent_id: string | null;
  active: boolean;
  last_used_at: string | null;
  created_at: string;
};

export type Notification = {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  created_at: string;
  read_at: string | null;
};

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };
