import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Phone, Sparkles } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getCompanyConfig, indexConfig } from "@/lib/crm-data";
import { seesTeamOrMore } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import type { Activity, Customer, Lead, Task, Vehicle } from "@/lib/types/crm";
import { displayPhone, embed, formatDate, formatDateTime, relativeTime } from "@/lib/utils";
import { HandlerChip, ScoreBar, StageChip, TemperatureChip } from "@/components/crm/chips";
import { nextBestAction } from "@/lib/ai/brain";
import { LeadActionsBar } from "@/components/lead/lead-actions-bar";
import { WhatsAppSendDialog } from "@/components/lead/whatsapp-send-dialog";
import { BolnaCallButton } from "@/components/lead/bolna-call-button";
import { QcallCallButton } from "@/components/lead/qcall-call-button";
import { WhatsAppChat } from "@/components/lead/whatsapp-chat";
import { whatsAppConfig } from "@/lib/whatsapp/client";
import { StageControl } from "@/components/lead/stage-control";
import { LogActivityForm } from "@/components/lead/log-activity-form";
import { LeadDetailsForm } from "@/components/lead/lead-details-form";
import { TaskPanel } from "@/components/lead/task-panel";
import { Timeline } from "@/components/lead/timeline";

export const metadata: Metadata = { title: "Lead" };

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const { data } = await supabase
    .from("leads")
    .select("*, customer:customers(*), vehicle:vehicles(*)")
    .eq("id", id)
    .maybeSingle();
  if (!data) notFound();
  const lead = data as Lead;
  const customer = embed<Customer>(data.customer)!;
  const vehicle = embed<Vehicle>(data.vehicle);

  const [{ data: acts }, { data: tasks }, cfg, { data: aiSettings }] = await Promise.all([
    supabase
      .from("activities")
      .select("*")
      .eq("lead_id", id)
      .order("occurred_at", { ascending: false })
      .limit(100),
    supabase.from("tasks").select("*").eq("lead_id", id).order("due_at").limit(50),
    getCompanyConfig(lead.company_id),
    supabase.from("ai_settings").select("handoff_sla_minutes").eq("company_id", lead.company_id).maybeSingle(),
  ]);
  const ix = indexConfig(cfg);
  const pipeline = ix.pipeline.get(lead.pipeline_id)!;
  const stage = ix.stage.get(lead.stage_id);
  const reason = lead.stage_reason_id ? ix.reason.get(lead.stage_reason_id) : null;
  const owner = lead.owner_id ? ix.person.get(lead.owner_id) : null;
  const ai = lead.ai_agent_id ? ix.ai.get(lead.ai_agent_id) : null;
  const pipelineHasAi = Boolean(pipeline.default_ai_agent_id);
  const teammates = cfg.staff.filter((p) => p.active && p.company_id === lead.company_id);
  const waNumber = customer.phone.replace(/^\+/, "");
  const next = nextBestAction(lead, stage?.name ?? null, aiSettings?.handoff_sla_minutes ?? 15);

  const allActs = (acts ?? []) as Activity[];
  const waMessages = allActs.filter((a) => a.kind === "whatsapp" && a.body).reverse();
  const lastInbound = waMessages.filter((m) => m.direction === "inbound").at(-1);
  const waConnected = Boolean(whatsAppConfig(ix.company.get(lead.company_id)?.code ?? ""));
  const withinSession = Boolean(lastInbound && Date.now() - new Date(lastInbound.occurred_at).getTime() < 24 * 3600_000);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-xl border bg-white p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
              <span className="font-semibold text-slate-700">{lead.lead_no}</span>
              <span>·</span>
              <span>{ix.company.get(lead.company_id)?.name}</span>
              <span>·</span>
              <span>{pipeline.name}</span>
              {lead.enquiry_count > 1 && <span className="chip bg-slate-50 text-slate-600 ring-slate-200">{lead.enquiry_count} enquiries</span>}
            </div>
            <h1 className="break-words text-2xl font-semibold sm:text-3xl">
              <Link href={`/crm/customers/${customer.id}`} className="hover:underline">
                {customer.full_name ?? "Unnamed customer"}
              </Link>
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              {stage && <StageChip name={stage.name} category={lead.stage_category} />}
              <span className="text-xs text-slate-400" title="Time since this lead entered its current stage">
                {relativeTime(lead.stage_changed_at)} in stage
              </span>
              {reason && <span className="text-xs text-slate-500">{reason.label}</span>}
              <TemperatureChip value={lead.temperature} />
              {lead.handler === "human" ? (
                <HandlerChip handler="human" label={owner?.full_name ?? "Unassigned"} />
              ) : (
                <HandlerChip handler={lead.handler} label={ai?.name} />
              )}
              {customer.dnd && <span className="chip bg-red-50 text-red-700 ring-red-200">Do not call</span>}
              <ScoreBar score={lead.score} />
            </div>
          </div>
          <div className="flex min-w-0 flex-col items-start gap-2 2xl:items-end">
            <div className="flex flex-wrap gap-2">
              <a href={`tel:${customer.phone}`} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm hover:bg-slate-50">
                <Phone className="h-4 w-4" /> {displayPhone(customer.phone)}
              </a>
              <WhatsAppSendDialog leadId={lead.id} waNumber={waNumber} />
              <BolnaCallButton leadId={lead.id} />
              <QcallCallButton leadId={lead.id} />
            </div>
            <LeadActionsBar
              leadId={lead.id}
              handler={lead.handler}
              isOpen={lead.stage_category === "open"}
              isMine={lead.owner_id === s.id}
              pipelineHasAi={pipelineHasAi}
              canAssign={seesTeamOrMore(s.profile.role)}
              teammates={teammates.map((p) => ({ id: p.id, name: p.full_name }))}
              demo={process.env.DEMO_MODE === "1"}
            />
          </div>
        </div>

        {next && (
          <div
            className={`mt-4 rounded-lg border p-3 text-sm ${next.urgent ? "border-red-200 bg-red-50 text-red-900" : "border-sky-200 bg-sky-50 text-sky-900"}`}
          >
            <span className="font-medium">Next step: </span>
            {next.text}
          </div>
        )}

        {(lead.needs_human || lead.ai_summary) && (
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {lead.needs_human && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
                <div className="font-medium text-amber-900">Needs a person</div>
                <div className="text-amber-800">
                  {lead.handoff_reason ?? "Handed over"} · {relativeTime(lead.handoff_at)}
                </div>
              </div>
            )}
            {lead.ai_summary && (
              <div className="rounded-lg border border-violet-200 bg-violet-50 p-3 text-sm">
                <div className="flex items-center gap-1.5 font-medium text-violet-900">
                  <Sparkles className="h-4 w-4" /> AI summary
                </div>
                <div className="text-violet-800">{lead.ai_summary}</div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(17rem,22rem)]">
        <div className="min-w-0 space-y-6">
          <WhatsAppChat leadId={lead.id} messages={waMessages} connected={waConnected} withinSession={withinSession} />
          {lead.stage_category === "open" && <LogActivityForm leadId={lead.id} />}
          <Timeline activities={allActs} ix={ix} />
        </div>

        <div className="space-y-6">
          <StageControl
            leadId={lead.id}
            currentStageId={lead.stage_id}
            stages={pipeline.stages.map((st) => ({
              id: st.id,
              name: st.name,
              category: st.category,
              reasons: st.reasons.map((r) => ({ id: r.id, label: r.label })),
            }))}
          />

          <TaskPanel leadId={lead.id} tasks={(tasks ?? []) as Task[]} people={Object.fromEntries(teammates.map((p) => [p.id, p.full_name]))} />

          <LeadDetailsForm
            leadId={lead.id}
            initial={{
              interest_model_id: lead.interest_model_id,
              interest_variant: lead.interest_variant,
              budget: lead.budget,
              exchange_required: lead.exchange_required,
              finance_required: lead.finance_required,
              insurance_required: lead.insurance_required,
              test_drive_requested: lead.test_drive_requested,
              purchase_timeline: lead.purchase_timeline,
              temperature: lead.temperature,
              branch_id: lead.branch_id,
              remarks: lead.remarks,
            }}
            models={cfg.models.map((m) => ({ id: m.id, label: `${m.make} ${m.model}` }))}
            branches={cfg.branches.map((b) => ({ id: b.id, label: b.name }))}
          />

          <div className="rounded-xl border bg-white p-4 text-sm">
            <h2 className="mb-3 font-semibold">Lead info</h2>
            <dl className="grid grid-cols-[120px_1fr] gap-y-1.5">
              <dt className="text-slate-500">Source</dt>
              <dd>{lead.source_id ? ix.source.get(lead.source_id)?.name : "—"}</dd>
              <dt className="text-slate-500">Campaign</dt>
              <dd>{lead.campaign ?? "—"}</dd>
              <dt className="text-slate-500">Form</dt>
              <dd>{lead.form_name ?? "—"}</dd>
              <dt className="text-slate-500">Created</dt>
              <dd>
                {formatDateTime(lead.created_at)} by {lead.created_via === "human" ? "a person" : lead.created_via}
              </dd>
              <dt className="text-slate-500">First response</dt>
              <dd>{formatDateTime(lead.first_response_at)}</dd>
              <dt className="text-slate-500">Attempts</dt>
              <dd>{lead.attempts}</dd>
              <dt className="text-slate-500">Next follow-up</dt>
              <dd>{lead.stage_category === "open" ? formatDateTime(lead.next_followup_at) : "—"}</dd>
            </dl>
          </div>

          {vehicle && (
            <div className="rounded-xl border bg-white p-4 text-sm">
              <h2 className="mb-3 font-semibold">Vehicle</h2>
              <dl className="grid grid-cols-[120px_1fr] gap-y-1.5">
                <dt className="text-slate-500">Registration</dt>
                <dd className="font-medium">{vehicle.registration_no ?? "—"}</dd>
                <dt className="text-slate-500">Car</dt>
                <dd>{[vehicle.make, vehicle.model, vehicle.variant].filter(Boolean).join(" ") || "—"}</dd>
                <dt className="text-slate-500">Odometer</dt>
                <dd>{vehicle.odometer_km ? `${vehicle.odometer_km.toLocaleString("en-IN")} km` : "—"}</dd>
                <dt className="text-slate-500">Last service</dt>
                <dd>{formatDate(vehicle.last_service_date)}</dd>
                <dt className="text-slate-500">Service due</dt>
                <dd>{formatDate(vehicle.next_service_due)}</dd>
                <dt className="text-slate-500">Insurance expiry</dt>
                <dd>{formatDate(vehicle.insurance_expiry)}</dd>
              </dl>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
