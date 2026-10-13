import Link from "next/link";
import type { Metadata } from "next";
import { activeCompanyId, requireUser, type SessionUser } from "@/lib/auth";
import { getCompanyConfig, indexConfig } from "@/lib/crm-data";
import { seesTeamOrMore } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { cn, formatCount } from "@/lib/utils";
import { PageHeader } from "@/components/crm/chips";
import { DailyLeadsChart } from "@/components/crm/daily-leads-chart";

export const metadata: Metadata = { title: "Dashboard" };

const PERIODS = { today: 1, "7d": 7, "30d": 30, "90d": 90 } as const;
type Period = keyof typeof PERIODS;

type Stat = {
  day: string;
  pipeline_id: string;
  source_id: string;
  created: number;
  created_by_ai: number;
  duplicates: number;
  handoffs: number;
  won: number;
  lost: number;
  junk: number;
};

const ZERO = "00000000-0000-0000-0000-000000000000";

function istDay(offsetDays = 0) {
  const d = new Date(Date.now() - offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d); // YYYY-MM-DD
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const s = await requireUser();
  const { period: raw } = await searchParams;
  const period: Period = raw && raw in PERIODS ? (raw as Period) : "7d";
  return seesTeamOrMore(s.profile.role) ? <CompanyDashboard s={s} period={period} /> : <PersonalDashboard s={s} />;
}

function Tile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "warn" | "good" }) {
  return (
    <div className="rounded-xl border bg-white p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={cn("mt-1 text-2xl font-semibold tabular-nums", tone === "warn" && "text-amber-600", tone === "good" && "text-emerald-700")}>
        {value}
      </div>
      {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");

/**
 * Managers and admins: numbers from lead_daily_stats (kept by triggers), so
 * the dashboard costs the same at 10 lakh leads a month as at 100.
 */
async function CompanyDashboard({ s, period }: { s: SessionUser; period: Period }) {
  const companyId = await activeCompanyId(s);
  const cfg = await getCompanyConfig(companyId);
  const ix = indexConfig(cfg);
  const supabase = await createClient();
  const days = PERIODS[period];
  const from = istDay(days - 1);

  let statsQ = supabase.from("lead_daily_stats").select("*").gte("day", from);
  if (companyId) statsQ = statsQ.eq("company_id", companyId);

  let handoffQ = supabase.from("leads").select("id", { count: "exact", head: true }).eq("needs_human", true).eq("stage_category", "open");
  let aiDueQ = supabase
    .from("leads")
    .select("id", { count: "exact", head: true })
    .eq("stage_category", "open")
    .neq("handler", "human")
    .lte("next_followup_at", new Date().toISOString());
  if (companyId) {
    handoffQ = handoffQ.eq("company_id", companyId);
    aiDueQ = aiDueQ.eq("company_id", companyId);
  }

  const [{ data: statRows }, { count: handoffs }, { count: aiDue }] = await Promise.all([statsQ.limit(20000), handoffQ, aiDueQ]);
  const stats = (statRows ?? []) as Stat[];

  const sum = (k: keyof Stat) => stats.reduce((n, r) => n + Number(r[k] ?? 0), 0);
  const t = {
    created: sum("created"),
    ai: sum("created_by_ai"),
    dup: sum("duplicates"),
    handoffs: sum("handoffs"),
    won: sum("won"),
    lost: sum("lost"),
    junk: sum("junk"),
  };

  // Per day for the chart, every day present even when zero.
  const byDay = new Map<string, number>();
  for (let i = days - 1; i >= 0; i--) byDay.set(istDay(i), 0);
  for (const r of stats) byDay.set(r.day, (byDay.get(r.day) ?? 0) + r.created);

  const group = (key: "source_id" | "pipeline_id") => {
    const m = new Map<string, { created: number; won: number; junk: number; ai: number; handoffs: number }>();
    for (const r of stats) {
      const g = m.get(r[key]) ?? { created: 0, won: 0, junk: 0, ai: 0, handoffs: 0 };
      g.created += r.created;
      g.won += r.won;
      g.junk += r.junk;
      g.ai += r.created_by_ai;
      g.handoffs += r.handoffs;
      m.set(r[key], g);
    }
    return [...m.entries()].sort((a, b) => b[1].created - a[1].created);
  };

  return (
    <>
      <PageHeader title="Dashboard" description={companyId ? ix.company.get(companyId)?.name : "All companies"}>
        <div className="flex rounded-lg border bg-white p-0.5 text-sm">
          {(Object.keys(PERIODS) as Period[]).map((p) => (
            <Link key={p} href={`?period=${p}`} className={cn("rounded-md px-3 py-1", p === period ? "bg-primary text-white" : "text-slate-600")}>
              {p === "today" ? "Today" : `${PERIODS[p]} days`}
            </Link>
          ))}
        </div>
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Tile label="New leads" value={formatCount(t.created)} hint={`${formatCount(t.dup)} repeat enquiries merged`} />
        <Tile label="Started by AI" value={pct(t.ai, t.created)} hint={`${formatCount(t.ai)} leads`} />
        <Tile label="Handed to people" value={formatCount(t.handoffs)} hint={`${pct(t.handoffs, t.created)} of new leads`} />
        <Tile label="Won" value={formatCount(t.won)} hint={`${pct(t.won, t.created)} of new leads`} tone="good" />
        <Tile label="Lost" value={formatCount(t.lost)} />
        <Tile label="Junk" value={formatCount(t.junk)} hint={pct(t.junk, t.created)} />
        <Link href="/crm/handoffs?view=all" className="block">
          <Tile label="Waiting for a person" value={formatCount(handoffs ?? 0)} hint={`AI calls due now: ${formatCount(aiDue ?? 0)}`} tone={(handoffs ?? 0) > 0 ? "warn" : undefined} />
        </Link>
      </div>

      <div className="mt-6 rounded-xl border bg-white p-4">
        <h2 className="text-sm font-semibold">New leads per day</h2>
        <DailyLeadsChart data={[...byDay.entries()].map(([day, created]) => ({ day, created }))} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {(
          [
            ["By source", "source_id", (id: string) => (id === ZERO ? "No source" : ix.source.get(id)?.name ?? "—")],
            ["By pipeline", "pipeline_id", (id: string) => {
              const p = ix.pipeline.get(id);
              return p ? `${companyId ? "" : `${ix.company.get(p.company_id)?.code} · `}${p.name}` : "—";
            }],
          ] as const
        ).map(([title, key, label]) => (
          <div key={key} className="overflow-hidden rounded-xl border bg-white">
            <h2 className="border-b px-4 py-3 text-sm font-semibold">{title}</h2>
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2"></th>
                  <th className="px-4 py-2 text-right">New</th>
                  <th className="px-4 py-2 text-right">By AI</th>
                  <th className="px-4 py-2 text-right">Handoffs</th>
                  <th className="px-4 py-2 text-right">Won</th>
                  <th className="px-4 py-2 text-right">Junk</th>
                </tr>
              </thead>
              <tbody className="divide-y tabular-nums">
                {group(key).slice(0, 12).map(([id, g]) => (
                  <tr key={id}>
                    <td className="px-4 py-2">{label(id)}</td>
                    <td className="px-4 py-2 text-right">{formatCount(g.created)}</td>
                    <td className="px-4 py-2 text-right">{pct(g.ai, g.created)}</td>
                    <td className="px-4 py-2 text-right">{formatCount(g.handoffs)}</td>
                    <td className="px-4 py-2 text-right">{formatCount(g.won)}</td>
                    <td className="px-4 py-2 text-right">{pct(g.junk, g.created)}</td>
                  </tr>
                ))}
                {stats.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                      No leads in this period yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </>
  );
}

/** Telecallers, consultants, advisors: their own work for today. */
async function PersonalDashboard({ s }: { s: SessionUser }) {
  const supabase = await createClient();
  const now = new Date().toISOString();
  const head = { count: "exact" as const, head: true };
  const [open, handoffs, due, tasks] = await Promise.all([
    supabase.from("leads").select("id", head).eq("owner_id", s.id).eq("stage_category", "open"),
    supabase.from("leads").select("id", head).eq("owner_id", s.id).eq("needs_human", true).eq("stage_category", "open"),
    supabase.from("leads").select("id", head).eq("owner_id", s.id).eq("stage_category", "open").lte("next_followup_at", now),
    supabase.from("tasks").select("id", head).eq("assignee_id", s.id).eq("status", "open").lte("due_at", now),
  ]);

  return (
    <>
      <PageHeader title={`Hello, ${s.profile.full_name.split(" ")[0]}`} description="Your work right now." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Link href="/crm/handoffs">
          <Tile label="Handed to you" value={formatCount(handoffs.count ?? 0)} hint="Waiting for you" tone={(handoffs.count ?? 0) > 0 ? "warn" : undefined} />
        </Link>
        <Link href="/crm/leads?owner=me">
          <Tile label="Follow-ups due" value={formatCount(due.count ?? 0)} />
        </Link>
        <Link href="/crm/tasks">
          <Tile label="Tasks due" value={formatCount(tasks.count ?? 0)} />
        </Link>
        <Link href="/crm/leads?owner=me">
          <Tile label="My open leads" value={formatCount(open.count ?? 0)} />
        </Link>
      </div>
    </>
  );
}
