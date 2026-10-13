import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AlertTriangle, Bot, MessageCircle, PlugZap } from "lucide-react";
import { activeCompanyId, requireUser } from "@/lib/auth";
import { getCompanyConfig, indexConfig } from "@/lib/crm-data";
import { inCallingWindow, qaFlags } from "@/lib/ai/brain";
import { isAdminRole, seesTeamOrMore } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import type { Activity, Lead } from "@/lib/types/crm";
import { cn, formatCount, relativeTime } from "@/lib/utils";
import { PageHeader } from "@/components/crm/chips";
import { AutopilotCard, type AiSettings } from "@/components/ai/autopilot-card";

export const metadata: Metadata = { title: "AI control room" };

const AI_ACTORS = "(ai_caller,ai_chatbot)";
const FLAG_LABELS = { too_short: "Very short call", no_summary: "No summary", complaint: "Complaint", handoff_unanswered: "Handoff unanswered" };

/**
 * Where a manager sees what the AI is doing and whether it can be trusted:
 * autopilot and autonomy per company, what the calls produced, which
 * handoffs are waiting too long, which calls to listen to, and which
 * integrations went quiet.
 */
export default async function AiControlRoom() {
  const s = await requireUser();
  if (!seesTeamOrMore(s.profile.role)) redirect("/crm");
  const companyId = await activeCompanyId(s);
  const cfg = await getCompanyConfig(companyId);
  const ix = indexConfig(cfg);
  const supabase = await createClient();
  const since24h = new Date(Date.now() - 86400000).toISOString();
  const scope = <T,>(q: T) => (companyId ? (q as unknown as { eq: (c: string, v: string) => T }).eq("company_id", companyId) : q);

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const from7 = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() - 6 * 86400000));

  const [{ data: settingsRows }, { data: outcomeRows }, { count: aiDue }, { data: waiting }, { data: recentAi }, { data: integrations }, { count: intakeFailed }] =
    await Promise.all([
      scope(supabase.from("ai_settings").select("*")),
      // Kept by apply_call_outcome; never counts the activity table itself.
      scope(supabase.from("ai_outcome_daily").select("day, outcome, n").gte("day", from7)).limit(5000),
      scope(
        supabase.from("leads").select("id", { count: "exact", head: true }).eq("stage_category", "open").neq("handler", "human").eq("needs_human", false).lte("next_followup_at", new Date().toISOString())
      ),
      scope(
        supabase.from("leads").select("id, lead_no, company_id, owner_id, handoff_reason, handoff_at").eq("needs_human", true).eq("stage_category", "open")
      )
        .order("handoff_at", { ascending: true })
        .limit(200),
      scope(
        supabase.from("activities").select("id, occurred_at, lead_id, outcome, duration_sec, summary, ai_agent_id, actor_type").filter("actor_type", "in", AI_ACTORS).eq("kind", "call")
      )
        .order("occurred_at", { ascending: false })
        .limit(150),
      isAdminRole(s.profile.role) ? scope(supabase.from("integrations").select("id, name, purpose, active, last_used_at, company_id")) : Promise.resolve({ data: [] }),
      isAdminRole(s.profile.role)
        ? scope(supabase.from("intake_queue").select("id", { count: "exact", head: true }).eq("status", "failed").gte("received_at", since24h))
        : Promise.resolve({ count: 0 }),
    ]);

  const settings = (settingsRows ?? []) as AiSettings[];
  const slaOf = new Map(settings.map((x) => [x.company_id, x.handoff_sla_minutes]));
  const late = ((waiting ?? []) as Pick<Lead, "id" | "lead_no" | "company_id" | "owner_id" | "handoff_reason" | "handoff_at">[]).filter(
    (l) => l.handoff_at && Date.now() - new Date(l.handoff_at).getTime() > (slaOf.get(l.company_id) ?? 15) * 60000
  );
  const flagged = ((recentAi ?? []) as Activity[])
    .map((a) => ({ a, flags: qaFlags(a) }))
    .filter((x) => x.flags.length > 0)
    .slice(0, 15);
  const byCode = new Map<string, number>();
  let callsToday = 0;
  for (const r of (outcomeRows ?? []) as { day: string; outcome: string; n: number }[]) {
    byCode.set(r.outcome, (byCode.get(r.outcome) ?? 0) + r.n);
    if (r.day === today) callsToday += r.n;
  }
  const outcomes = [...byCode.entries()].sort((a, b) => b[1] - a[1]);
  const totalOutcomes = outcomes.reduce((n, [, c]) => n + c, 0);
  const quiet = ((integrations ?? []) as { id: string; name: string; purpose: string; active: boolean; last_used_at: string | null; company_id: string }[]).filter(
    (i) => i.active && (!i.last_used_at || Date.now() - new Date(i.last_used_at).getTime() > 86400000)
  );
  const demo = process.env.DEMO_MODE === "1";

  return (
    <>
      <PageHeader title="AI control room" description="What the AI is doing, what it may decide alone, and where a person is needed.">
        {demo && (
          <Link href="/crm/ai/chat" className="inline-flex items-center gap-2 rounded-lg border bg-white px-3 py-2 text-sm hover:bg-slate-50">
            <MessageCircle className="h-4 w-4" /> Try the chatbot
          </Link>
        )}
      </PageHeader>

      {demo && (
        <div className="mb-6 rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900">
          <strong>Demo mode.</strong> AI calls are simulated through the same rules a real Rootle / Qcall call will use. Nothing is dialled and no
          customer is contacted.
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {settings.map((st) => (
          <AutopilotCard
            key={st.company_id}
            company={ix.company.get(st.company_id)?.name ?? ""}
            settings={st}
            inWindow={inCallingWindow(st.calling_start, st.calling_end)}
            canEdit={isAdminRole(s.profile.role)}
            canRun={demo && (isAdminRole(s.profile.role) || s.profile.role === "sales_manager")}
          />
        ))}
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="AI calls & chats today" value={formatCount(callsToday)} icon={<Bot className="h-4 w-4" />} />
        <Stat label="AI follow-ups due now" value={formatCount(aiDue ?? 0)} />
        <Stat label="Waiting for a person" value={formatCount(waiting?.length ?? 0)} />
        <Stat label="Over the response target" value={formatCount(late.length)} warn={late.length > 0} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold">What AI calls produced (7 days)</h2>
          {outcomes.length === 0 && <p className="text-sm text-slate-500">No AI calls yet.</p>}
          <ul className="space-y-2">
            {outcomes.map(([code, n]) => (
              <li key={code} className="text-sm">
                <div className="mb-0.5 flex justify-between">
                  <span className="capitalize text-slate-700">{code.replace(/_/g, " ")}</span>
                  <span className="tabular-nums text-slate-500">
                    {formatCount(n)} · {Math.round((n / totalOutcomes) * 100)}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-100">
                  <div className="h-1.5 rounded-full bg-primary" style={{ width: `${Math.max(2, (n / outcomes[0][1]) * 100)}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-xl border bg-white p-4">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="h-4 w-4 text-amber-500" /> Handoffs over the response target
          </h2>
          {late.length === 0 && <p className="text-sm text-slate-500">None. Every handoff has been picked up in time.</p>}
          <ul className="divide-y text-sm">
            {late.slice(0, 12).map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <Link href={`/crm/leads/${l.id}`} className="font-medium text-primary hover:underline">
                    {l.lead_no}
                  </Link>
                  <div className="truncate text-xs text-slate-500">{l.handoff_reason}</div>
                </div>
                <div className="shrink-0 text-right text-xs">
                  <div className="text-slate-700">{l.owner_id ? ix.person.get(l.owner_id)?.full_name : "Unassigned"}</div>
                  <div className="text-red-600">waiting {relativeTime(l.handoff_at).replace(" ago", "")}</div>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-xl border bg-white p-4">
          <h2 className="mb-1 text-sm font-semibold">Calls to listen to</h2>
          <p className="mb-3 text-xs text-slate-500">Recent AI calls that look wrong: very short for a connected call, no summary, or a complaint.</p>
          {flagged.length === 0 && <p className="text-sm text-slate-500">Nothing flagged in the last 150 AI calls.</p>}
          <ul className="divide-y text-sm">
            {flagged.map(({ a, flags }) => (
              <li key={`${a.id}-${a.occurred_at}`} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  {a.lead_id ? (
                    <Link href={`/crm/leads/${a.lead_id}`} className="font-medium text-primary hover:underline">
                      {a.outcome?.replace(/_/g, " ")}
                    </Link>
                  ) : (
                    a.outcome
                  )}
                  <div className="text-xs text-slate-500">
                    {a.ai_agent_id ? ix.ai.get(a.ai_agent_id)?.name : "AI"} · {relativeTime(a.occurred_at)}
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-1">
                  {flags.map((f) => (
                    <span key={f} className="chip bg-amber-50 text-amber-800 ring-amber-200">
                      {FLAG_LABELS[f]}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>

        {isAdminRole(s.profile.role) && (
          <section className="rounded-xl border bg-white p-4">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <PlugZap className="h-4 w-4" /> Integration health
            </h2>
            <p className={cn("mb-2 text-sm", (intakeFailed ?? 0) > 0 ? "text-red-600" : "text-slate-600")}>
              Intake failures in the last 24 h: {formatCount(intakeFailed ?? 0)}
            </p>
            {quiet.length === 0 ? (
              <p className="text-sm text-slate-500">Every active integration has sent something in the last 24 hours.</p>
            ) : (
              <ul className="divide-y text-sm">
                {quiet.map((i) => (
                  <li key={i.id} className="flex justify-between py-2">
                    <span>
                      {i.name} <span className="text-xs text-slate-500">({i.purpose})</span>
                    </span>
                    <span className="text-xs text-amber-700">{i.last_used_at ? `silent since ${relativeTime(i.last_used_at)}` : "never used"}</span>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/crm/settings/integrations" className="mt-2 inline-block text-xs text-primary hover:underline">
              Manage integrations →
            </Link>
          </section>
        )}
      </div>
    </>
  );
}

function Stat({ label, value, icon, warn }: { label: string; value: string; icon?: React.ReactNode; warn?: boolean }) {
  return (
    <div className="rounded-xl border bg-white p-4">
      <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">
        {icon}
        {label}
      </div>
      <div className={cn("mt-1 text-2xl font-semibold tabular-nums", warn && "text-amber-600")}>{value}</div>
    </div>
  );
}
