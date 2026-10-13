import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Mail, MapPin, Phone } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getCompanyConfig, indexConfig, type ConfigIndex } from "@/lib/crm-data";
import { ACTIVITY_LABELS, ACTOR_LABELS } from "@/lib/constants";
import type { Activity, Customer, Lead, Vehicle } from "@/lib/types/crm";
import { displayPhone, formatCount, formatDate, formatDateTime, relativeTime } from "@/lib/utils";
import { HandlerChip, PageHeader, StageChip, TemperatureChip } from "@/components/crm/chips";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CustomerEditForm } from "@/components/customers/customer-edit-form";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEAD_LIMIT = 100;
const ACTIVITY_LIMIT = 50;

type LeadRow = Pick<
  Lead,
  | "id"
  | "lead_no"
  | "company_id"
  | "pipeline_id"
  | "stage_id"
  | "stage_category"
  | "temperature"
  | "handler"
  | "ai_agent_id"
  | "owner_id"
  | "created_at"
>;
type ActivityRow = Pick<
  Activity,
  "id" | "occurred_at" | "lead_id" | "kind" | "actor_type" | "actor_id" | "ai_agent_id" | "outcome" | "summary" | "body"
>;

function actorName(a: ActivityRow, idx: ConfigIndex): string {
  if (a.actor_type === "human") return (a.actor_id && idx.person.get(a.actor_id)?.full_name) || "Person";
  if (a.ai_agent_id) return idx.ai.get(a.ai_agent_id)?.name ?? ACTOR_LABELS[a.actor_type];
  return ACTOR_LABELS[a.actor_type];
}

const th = "h-9 px-3";
const td = "px-3 py-2";

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const supabase = await createClient();

  const [{ data: customer }, { data: vehicleData }, { data: leadData }, cfg] = await Promise.all([
    supabase.from("customers").select("*").eq("id", id).maybeSingle(),
    supabase
      .from("vehicles")
      .select(
        "id, registration_no, make, model, variant, fuel, mfg_year, odometer_km, last_service_date, next_service_due, insurance_expiry"
      )
      .eq("customer_id", id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("leads")
      .select("id, lead_no, company_id, pipeline_id, stage_id, stage_category, temperature, handler, ai_agent_id, owner_id, created_at")
      .eq("customer_id", id)
      .order("created_at", { ascending: false })
      .limit(LEAD_LIMIT),
    getCompanyConfig(null),
  ]);
  if (!customer) notFound();

  const c = customer as Customer;
  const vehicles = (vehicleData ?? []) as Vehicle[];
  const leads = (leadData ?? []) as LeadRow[];
  const idx = indexConfig(cfg);
  const leadById = new Map(leads.map((l) => [l.id, l]));

  let activities: ActivityRow[] = [];
  if (leads.length) {
    const { data } = await supabase
      .from("activities")
      .select("id, occurred_at, lead_id, kind, actor_type, actor_id, ai_agent_id, outcome, summary, body")
      .in(
        "lead_id",
        leads.map((l) => l.id)
      )
      .order("occurred_at", { ascending: false })
      .limit(ACTIVITY_LIMIT);
    activities = (data ?? []) as ActivityRow[];
  }

  return (
    <div>
      <Link href="/crm/customers" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" /> Customers
      </Link>
      <PageHeader
        title={c.full_name || "Unnamed customer"}
        description={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Phone className="h-3.5 w-3.5" />
              {displayPhone(c.phone)}
            </span>
            {c.email && (
              <span className="inline-flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5" />
                {c.email}
              </span>
            )}
            {c.city && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5" />
                {c.city}
              </span>
            )}
            <span>Customer since {formatDate(c.created_at)}</span>
          </span>
        }
      >
        {c.dnd && <span className="chip bg-rose-50 text-rose-700 ring-rose-200">DND — do not contact</span>}
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-6">
          {/* Leads */}
          <section className="rounded-xl border bg-white">
            <h2 className="px-4 pt-4 text-sm font-semibold text-slate-700">
              Leads <span className="font-normal text-slate-400">{formatCount(leads.length)}</span>
            </h2>
            {leads.length === 0 ? (
              <p className="px-4 py-6 text-sm text-slate-500">No leads you can see for this customer.</p>
            ) : (
              <Table className="mt-2">
                <TableHeader>
                  <TableRow>
                    <TableHead className={th}>Lead</TableHead>
                    <TableHead className={th}>Company</TableHead>
                    <TableHead className={th}>Pipeline</TableHead>
                    <TableHead className={th}>Stage</TableHead>
                    <TableHead className={th}>Temp.</TableHead>
                    <TableHead className={th}>Handler</TableHead>
                    <TableHead className={th}>Owner</TableHead>
                    <TableHead className={th}>Created</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {leads.map((l) => {
                    const stage = idx.stage.get(l.stage_id);
                    return (
                      <TableRow key={l.id}>
                        <TableCell className={td}>
                          <Link href={`/crm/leads/${l.id}`} className="font-medium text-primary hover:underline">
                            {l.lead_no}
                          </Link>
                        </TableCell>
                        <TableCell className={td}>{idx.company.get(l.company_id)?.code ?? "—"}</TableCell>
                        <TableCell className={td}>{idx.pipeline.get(l.pipeline_id)?.name ?? "—"}</TableCell>
                        <TableCell className={td}>
                          <StageChip name={stage?.name ?? "—"} category={l.stage_category} />
                        </TableCell>
                        <TableCell className={td}>
                          <TemperatureChip value={l.temperature} />
                        </TableCell>
                        <TableCell className={td}>
                          <HandlerChip
                            handler={l.handler}
                            label={l.handler !== "human" && l.ai_agent_id ? idx.ai.get(l.ai_agent_id)?.name : null}
                          />
                        </TableCell>
                        <TableCell className={td}>
                          {(l.owner_id && idx.person.get(l.owner_id)?.full_name) || (
                            <span className="text-slate-400">—</span>
                          )}
                        </TableCell>
                        <TableCell className={`${td} whitespace-nowrap text-slate-500`}>
                          {formatDate(l.created_at)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </section>

          {/* Vehicles */}
          <section className="rounded-xl border bg-white">
            <h2 className="px-4 pt-4 text-sm font-semibold text-slate-700">
              Vehicles <span className="font-normal text-slate-400">{formatCount(vehicles.length)}</span>
            </h2>
            {vehicles.length === 0 ? (
              <p className="px-4 py-6 text-sm text-slate-500">No vehicles on record.</p>
            ) : (
              <Table className="mt-2">
                <TableHeader>
                  <TableRow>
                    <TableHead className={th}>Registration</TableHead>
                    <TableHead className={th}>Vehicle</TableHead>
                    <TableHead className={th}>Fuel</TableHead>
                    <TableHead className={th}>Year</TableHead>
                    <TableHead className={`${th} text-right`}>Odometer</TableHead>
                    <TableHead className={th}>Last service</TableHead>
                    <TableHead className={th}>Next service</TableHead>
                    <TableHead className={th}>Insurance expiry</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {vehicles.map((v) => (
                    <TableRow key={v.id}>
                      <TableCell className={`${td} font-medium tabular-nums`}>{v.registration_no ?? "—"}</TableCell>
                      <TableCell className={td}>
                        {[v.make, v.model, v.variant].filter(Boolean).join(" ") || "—"}
                      </TableCell>
                      <TableCell className={`${td} capitalize`}>{v.fuel ?? "—"}</TableCell>
                      <TableCell className={td}>{v.mfg_year ?? "—"}</TableCell>
                      <TableCell className={`${td} text-right tabular-nums`}>
                        {v.odometer_km === null ? "—" : `${formatCount(v.odometer_km)} km`}
                      </TableCell>
                      <TableCell className={`${td} whitespace-nowrap`}>{formatDate(v.last_service_date)}</TableCell>
                      <TableCell className={`${td} whitespace-nowrap`}>{formatDate(v.next_service_due)}</TableCell>
                      <TableCell className={`${td} whitespace-nowrap`}>{formatDate(v.insurance_expiry)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </section>

          {/* Activity */}
          <section className="rounded-xl border bg-white">
            <h2 className="px-4 pt-4 text-sm font-semibold text-slate-700">
              Recent activity <span className="font-normal text-slate-400">last {ACTIVITY_LIMIT}</span>
            </h2>
            {activities.length === 0 ? (
              <p className="px-4 py-6 text-sm text-slate-500">Nothing logged yet.</p>
            ) : (
              <ul className="divide-y">
                {activities.map((a) => {
                  const lead = a.lead_id ? leadById.get(a.lead_id) : undefined;
                  const text = a.summary || a.body;
                  return (
                    <li key={`${a.id}-${a.occurred_at}`} className="flex gap-4 px-4 py-3 text-sm">
                      <div className="w-28 shrink-0 text-xs text-slate-500">
                        <div className="whitespace-nowrap">{formatDateTime(a.occurred_at)}</div>
                        <div>{relativeTime(a.occurred_at)}</div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium">{ACTIVITY_LABELS[a.kind] ?? a.kind}</span>
                          <span className="text-slate-500">by {actorName(a, idx)}</span>
                          {a.outcome && (
                            <span className="chip bg-slate-100 text-slate-700 ring-slate-200">{a.outcome}</span>
                          )}
                          {lead && (
                            <Link href={`/crm/leads/${lead.id}`} className="text-xs text-primary hover:underline">
                              {lead.lead_no}
                            </Link>
                          )}
                        </div>
                        {text && <p className="mt-0.5 line-clamp-3 whitespace-pre-line text-slate-600">{text}</p>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <aside className="space-y-6">
          <section className="rounded-xl border bg-white p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-700">Details</h2>
            <CustomerEditForm
              customer={{ id: c.id, full_name: c.full_name, email: c.email, city: c.city, dnd: c.dnd }}
            />
          </section>
        </aside>
      </div>
    </div>
  );
}
