import type { ActorType, AiProvider, PipelineKind, StageCategory, Temperature } from "@/lib/types/crm";

export const CATEGORY_STYLES: Record<StageCategory, string> = {
  open: "bg-sky-50 text-sky-700 ring-sky-200",
  won: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  lost: "bg-rose-50 text-rose-700 ring-rose-200",
  junk: "bg-slate-100 text-slate-600 ring-slate-200",
};

export const TEMPERATURE_STYLES: Record<Temperature, string> = {
  hot: "bg-red-50 text-red-700 ring-red-200",
  warm: "bg-amber-50 text-amber-700 ring-amber-200",
  cold: "bg-blue-50 text-blue-700 ring-blue-200",
};

export const ACTOR_LABELS: Record<ActorType, string> = {
  human: "Person",
  ai_chatbot: "AI chatbot",
  ai_caller: "AI caller",
  automation: "Automation",
  integration: "Integration",
  system: "System",
};

export const ACTOR_STYLES: Record<ActorType, string> = {
  human: "bg-slate-100 text-slate-700 ring-slate-200",
  ai_chatbot: "bg-violet-50 text-violet-700 ring-violet-200",
  ai_caller: "bg-violet-50 text-violet-700 ring-violet-200",
  automation: "bg-teal-50 text-teal-700 ring-teal-200",
  integration: "bg-cyan-50 text-cyan-700 ring-cyan-200",
  system: "bg-slate-50 text-slate-500 ring-slate-200",
};

export const PROVIDER_LABELS: Record<AiProvider, string> = {
  rootle: "Rootle",
  qcall: "Qcall",
  mcubes: "MCubes",
  cloud_connect: "Cloud Connect",
  own_chatbot: "TSG Chatbot",
  own_whatsapp: "TSG WhatsApp",
  internal: "Simulator",
  other: "Other",
};

export const PIPELINE_KIND_LABELS: Record<PipelineKind, string> = {
  new_car: "New car",
  used_car: "Used car / exchange",
  finance: "Finance",
  accessories: "Accessories",
  service: "Service",
  insurance: "Insurance",
  bodyshop: "Bodyshop / claim",
  b2b: "B2B",
  other: "Other",
};

export const PIPELINE_KINDS = Object.keys(PIPELINE_KIND_LABELS) as PipelineKind[];

export const ACTIVITY_LABELS: Record<string, string> = {
  enquiry: "Enquiry",
  call: "Call",
  whatsapp: "WhatsApp",
  sms: "SMS",
  email: "Email",
  note: "Note",
  stage_change: "Stage change",
  assignment: "Assignment",
  handoff: "Handoff",
  ai_summary: "AI summary",
  task: "Task",
  visit: "Visit",
  test_drive: "Test drive",
  system: "System",
};

/** Outcomes a person can pick when logging a call. */
export const CALL_OUTCOMES = [
  "Connected",
  "No answer",
  "Busy",
  "Switched off",
  "Wrong number",
  "Callback requested",
] as const;
