import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeft, ArrowUpRight, CalendarClock, ClipboardList, History, MessageCircle, Phone, Sparkles } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getCompanyConfig, indexConfig } from "@/lib/crm-data";
import { seesTeamOrMore } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import type { Activity, Customer, Lead, Task, Vehicle } from "@/lib/types/crm";
import { cn, displayPhone, embed, formatDate, formatDateTime, relativeTime } from "@/lib/utils";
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
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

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

  const source = lead.source_id ? ix.source.get(lead.source_id)?.name : null;
  const due = lead.stage_category === "open" ? lead.next_followup_at : null;

  return (
    <div className="space-y-5">
      <nav aria-label="Lead navigation" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <Link href="/crm/leads" className="inline-flex items-center gap-1.5 rounded-sm font-medium text-primary hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> Leads
        </Link>
        <span className="text-muted-foreground" aria-current="page">{lead.lead_no}</span>
      </nav>

      <header className="overflow-hidden rounded-xl border bg-white">
        <div className="flex flex-wrap items-start justify-between gap-4 p-4 sm:p-6">
          <div className="min-w-0">
            <p className="mb-1 text-sm text-muted-foreground">{ix.company.get(lead.company_id)?.name} / {pipeline.name}</p>
            <h1 className="break-words text-2xl font-semibold tracking-tight sm:text-3xl">{customer.full_name ?? "Unnamed customer"}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {stage && <StageChip name={stage.name} category={lead.stage_category} />}
              <TemperatureChip value={lead.temperature} />
              {customer.dnd && <span className="chip bg-red-50 text-red-700 ring-red-200">Do not call</span>}
              {lead.enquiry_count > 1 && <span className="chip bg-slate-50 text-slate-600 ring-slate-200">{lead.enquiry_count} enquiries</span>}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href={`/crm/customers/${customer.id}`}>Customer profile <ArrowUpRight aria-hidden /></Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <a href={`tel:${customer.phone}`}><Phone aria-hidden />{displayPhone(customer.phone)}</a>
            </Button>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-px border-t bg-border lg:grid-cols-4">
          <SummaryItem label="Enquiry source">{source ?? "Not recorded"}</SummaryItem>
          <SummaryItem label="Recorded in CRM"><time dateTime={lead.created_at}>{formatDateTime(lead.created_at)}</time><p className="mt-0.5 text-xs font-normal text-muted-foreground">By {lead.created_via === "human" ? "a person" : lead.created_via}</p></SummaryItem>
          <SummaryItem label="Handled by"><HandlerChip handler={lead.handler} label={lead.handler === "human" ? owner?.full_name ?? "Unassigned" : ai?.name} /></SummaryItem>
          <SummaryItem label="Next follow-up">{due ? <time dateTime={due}>{formatDateTime(due)}</time> : "Not scheduled"}</SummaryItem>
        </dl>
      </header>

      {next && (
        <section aria-labelledby="next-step" className={cn("flex items-start gap-3 rounded-xl border p-4", next.urgent ? "border-rose-200 bg-rose-50 text-rose-900" : "border-primary/15 bg-secondary text-secondary-foreground")}>
          <CalendarClock className="mt-0.5 size-5 shrink-0" aria-hidden />
          <div className="min-w-0">
            <h2 id="next-step" className="font-semibold">Next action</h2>
            <p className="mt-0.5 break-words text-sm">{next.text}</p>
          </div>
        </section>
      )}

      <Tabs defaultValue="activity">
        <TabsList aria-label="Lead workspace" className="grid h-auto w-full grid-cols-2 justify-stretch border bg-white sm:inline-grid sm:w-auto sm:grid-cols-4">
          <TabsTrigger value="activity" className="justify-start gap-2 data-[state=active]:bg-secondary data-[state=active]:text-primary"><History className="size-4" aria-hidden /> Activity</TabsTrigger>
          <TabsTrigger value="follow-ups" className="justify-start gap-2 data-[state=active]:bg-secondary data-[state=active]:text-primary"><CalendarClock className="size-4" aria-hidden /> Follow-ups</TabsTrigger>
          <TabsTrigger value="details" className="justify-start gap-2 data-[state=active]:bg-secondary data-[state=active]:text-primary"><ClipboardList className="size-4" aria-hidden /> Details</TabsTrigger>
          <TabsTrigger value="contact" className="justify-start gap-2 data-[state=active]:bg-secondary data-[state=active]:text-primary"><MessageCircle className="size-4" aria-hidden /> Contact</TabsTrigger>
        </TabsList>

        <TabsContent value="activity" forceMount className="space-y-4 data-[state=inactive]:hidden">
          {(lead.needs_human || lead.ai_summary) && (
            <section className="divide-y overflow-hidden rounded-xl border bg-white">
              {lead.needs_human && (
                <div className="bg-amber-50 p-4 text-sm text-amber-900">
                  <h2 className="font-semibold">Needs a person</h2>
                  <p className="mt-1 break-words">{lead.handoff_reason ?? "Handed over"} <span className="text-xs">({relativeTime(lead.handoff_at)})</span></p>
                </div>
              )}
              {lead.ai_summary && (
                <div className="p-4 text-sm">
                  <h2 className="flex items-center gap-2 font-semibold"><Sparkles className="size-4 text-primary" aria-hidden /> AI summary</h2>
                  <p className="mt-2 whitespace-pre-wrap break-words text-slate-700">{lead.ai_summary}</p>
                </div>
              )}
            </section>
          )}
          <Timeline activities={allActs} ix={ix} />
          {lead.stage_category === "open" && (
            <details className="rounded-xl border bg-white">
              <summary className="cursor-pointer px-4 py-3 font-semibold text-primary">Log activity</summary>
              <div className="border-t p-2"><LogActivityForm leadId={lead.id} /></div>
            </details>
          )}
        </TabsContent>

        <TabsContent value="follow-ups" forceMount className="grid items-start gap-4 data-[state=inactive]:hidden xl:grid-cols-2">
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

          <section className="rounded-xl border bg-white p-4 xl:col-span-2">
            <h2 className="mb-3 font-semibold">Assignment and routing</h2>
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
          </section>
        </TabsContent>

        <TabsContent value="details" forceMount className="grid items-start gap-4 data-[state=inactive]:hidden xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="min-w-0">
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
          </div>
          <div className="min-w-0 space-y-4">
            <div className="rounded-xl border bg-white p-4 text-sm">
              <h2 className="mb-3 font-semibold">Stage history</h2>
              <p>{relativeTime(lead.stage_changed_at)} in stage{reason ? ` · ${reason.label}` : ""}</p>
              {lead.score !== null && <div className="mt-2 flex items-center gap-2 text-muted-foreground">Lead score <ScoreBar score={lead.score} /></div>}
            </div>
            <div className="rounded-xl border bg-white p-4 text-sm">
              <h2 className="mb-3 font-semibold">Enquiry details</h2>
              <dl className="grid grid-cols-[minmax(6rem,1fr)_minmax(0,2fr)] gap-x-3 gap-y-2 [&>dd]:break-words">
                <dt className="text-slate-500">Campaign</dt>
                <dd>{lead.campaign ?? "—"}</dd>
                <dt className="text-slate-500">Form</dt>
                <dd>{lead.form_name ?? "—"}</dd>
                <dt className="text-slate-500">First response</dt>
                <dd>{formatDateTime(lead.first_response_at)}</dd>
                <dt className="text-slate-500">Attempts</dt>
                <dd>{lead.attempts}</dd>
              </dl>
            </div>

            {vehicle && (
              <div className="rounded-xl border bg-white p-4 text-sm">
                <h2 className="mb-3 font-semibold">Vehicle</h2>
                <dl className="grid grid-cols-[minmax(6rem,1fr)_minmax(0,2fr)] gap-x-3 gap-y-2 [&>dd]:break-words">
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
        </TabsContent>

        <TabsContent value="contact" forceMount className="space-y-4 data-[state=inactive]:hidden">
          <section className="rounded-xl border bg-white p-4">
            <h2 className="mb-3 font-semibold">Contact options</h2>
            <div className="flex flex-wrap gap-2">
              <WhatsAppSendDialog leadId={lead.id} waNumber={waNumber} />
              <BolnaCallButton leadId={lead.id} />
              <QcallCallButton leadId={lead.id} />
            </div>
          </section>
          <WhatsAppChat leadId={lead.id} messages={waMessages} connected={waConnected} withinSession={withinSession} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function SummaryItem({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 bg-white px-4 py-3 sm:px-6">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words text-sm font-semibold [&>span]:whitespace-normal">{children}</dd>
    </div>
  );
}
