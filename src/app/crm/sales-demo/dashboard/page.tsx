import Link from "next/link";
import { ArrowRight, BadgeCheck, CalendarCheck, CalendarClock, CheckSquare, CircleMinus, Columns3, FolderOpen, LayoutDashboard } from "lucide-react";
import { Empty } from "@/components/crm/chips";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { SALES_CURRENCIES, SALES_STAGES, type DemoSalesDashboard } from "@/lib/demo-sales";
import { createClient } from "@/lib/supabase/server";
import { cn, formatCount, formatDate, formatDateKeyIST } from "@/lib/utils";

export default async function SalesDashboardPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const workspace = await supabase.from("demo_sales_workspaces").select("id").eq("owner_id", user.id).maybeSingle();

  return (
    <>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b pb-5">
        <div>
          <p className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-600">
            <LayoutDashboard className="h-4 w-4 text-primary" aria-hidden /> Sales demo
          </p>
          <h1 className="text-[1.75rem] font-semibold leading-tight text-foreground sm:text-[2rem]">Sales dashboard</h1>
        </div>
        <nav aria-label="Sales demo" className="flex flex-wrap gap-2">
          <Button asChild variant="outline"><Link href="/crm/sales-demo"><Columns3 className="h-4 w-4" aria-hidden /> Pipeline</Link></Button>
          <Button asChild><Link href="/crm/sales-demo/tasks"><CheckSquare className="h-4 w-4" aria-hidden /> My Tasks</Link></Button>
        </nav>
      </header>
      {workspace.error ? <Empty title="Could not load the Sales dashboard">Refresh the page to try again.</Empty> : !workspace.data
        ? <Empty title="Open your Sales demo first"><Link href="/crm/sales-demo" className="text-primary hover:underline">Go to Sales demo</Link></Empty>
        : <DashboardSummary workspaceId={workspace.data.id} supabase={supabase} />}
    </>
  );
}

async function DashboardSummary({ workspaceId, supabase }: {
  workspaceId: string;
  supabase: Awaited<ReturnType<typeof createClient>>;
}) {
  const { data, error } = await supabase.rpc("demo_sales_dashboard", { p_workspace: workspaceId, p_today: formatDateKeyIST() });
  if (error || !data) return <Empty title="Could not load the Sales dashboard">Refresh the page to try again.</Empty>;
  const summary = data as DemoSalesDashboard;
  const stages = SALES_STAGES.map((stage) => {
    const rows = summary.stage_values.filter((row) => row.stage === stage.id);
    return {
      ...stage,
      count: rows.reduce((total, row) => total + row.deal_count, 0),
      values: SALES_CURRENCIES.flatMap((currency) => {
        const amount = rows.find((row) => row.currency === currency)?.total_amount;
        return amount == null ? [] : [{ currency, amount }];
      }),
    };
  });
  const highestStageCount = Math.max(1, ...stages.map((stage) => stage.count));
  const openCount = stages
    .filter((stage) => stage.id !== "won" && stage.id !== "lost")
    .reduce((total, stage) => total + stage.count, 0);
  const metrics = [
    { label: "Open deals", value: openCount, Icon: FolderOpen, tone: "bg-blue-50 text-blue-700" },
    { label: "Won deals", value: stages.find((stage) => stage.id === "won")?.count ?? 0, Icon: BadgeCheck, tone: "bg-emerald-50 text-emerald-700" },
    { label: "Lost deals", value: stages.find((stage) => stage.id === "lost")?.count ?? 0, Icon: CircleMinus, tone: "bg-slate-100 text-slate-600" },
    {
      label: "Overdue tasks", value: summary.overdue_count, Icon: CalendarClock,
      tone: summary.overdue_count > 0 ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-600",
    },
  ];
  const money = new Map(SALES_CURRENCIES.map((currency) =>
    [currency, new Intl.NumberFormat("en-IN", { style: "currency", currency })]));

  return (
    <div className="space-y-6">
      <dl aria-label="Sales totals" className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-slate-200 sm:grid-cols-4">
        {metrics.map(({ label, value, Icon, tone }) => (
          <div key={label} className="grid min-w-0 content-start bg-white p-3 sm:p-4">
            <dt className="relative text-sm font-medium text-slate-600 lg:pl-11">
              <span className={cn("mb-2 grid h-8 w-8 place-items-center rounded-lg lg:absolute lg:left-0 lg:top-0 lg:mb-0", tone)}>
                <Icon className="h-4 w-4" aria-hidden />
              </span>
              <span>{label}</span>
            </dt>
            <dd className="mt-0.5 break-words text-3xl font-semibold leading-tight tracking-tight text-slate-950 tabular-nums lg:pl-11">{formatCount(value)}</dd>
          </div>
        ))}
      </dl>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-labelledby="pipeline-value-title" className="min-w-0 overflow-hidden rounded-xl border bg-white">
          <header className="px-3 py-4 sm:px-5">
            <h2 id="pipeline-value-title" className="text-base font-semibold text-slate-950">Pipeline by stage</h2>
            <p className="mt-1 text-sm text-slate-600">Deal counts and values in their original currencies.</p>
          </header>
          <table aria-labelledby="pipeline-value-title" className="w-full table-fixed border-t text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th scope="col" className="w-[33%] px-3 py-2.5 text-left font-medium sm:px-5">Stage</th>
                <th scope="col" className="w-[16%] px-1 py-2.5 text-right font-medium">Deals</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium sm:px-5">Deal value</th>
              </tr>
            </thead>
            <tbody className="divide-y border-t">
              {stages.map((stage) => (
                <tr key={stage.id} className="align-top">
                  <th scope="row" className="px-3 py-3 text-left font-medium text-slate-900 sm:px-5">
                    {stage.label}
                    <div className="mt-2 h-1.5 max-w-32 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                      <div className={cn("h-full rounded-full", stage.dot)} style={{ width: `${stage.count / highestStageCount * 100}%` }} />
                    </div>
                  </th>
                  <td className="break-words px-1 py-3 text-right tabular-nums">{formatCount(stage.count)}</td>
                  <td className="px-3 py-3 text-right sm:px-5">
                    {stage.values.length ? (
                      <ul className="space-y-1">
                        {stage.values.map(({ currency, amount }) => (
                          <li key={currency} className="flex flex-wrap items-baseline justify-end gap-x-2">
                            <span className="text-xs font-medium text-slate-600">{currency}</span>
                            <span className="min-w-0 break-words font-medium tabular-nums text-slate-900">{money.get(currency)?.format(amount)}</span>
                          </li>
                        ))}
                      </ul>
                    ) : <span className="text-slate-600"><span aria-hidden>—</span><span className="sr-only">No deal value</span></span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section aria-labelledby="overdue-follow-ups-title" className="overflow-hidden rounded-xl border bg-white">
          <header className="px-3 py-4 sm:px-5">
            <h2 id="overdue-follow-ups-title" className="text-base font-semibold text-slate-950">Overdue follow-ups</h2>
            {summary.overdue_tasks.length > 0 && (
              <p className="mt-1 text-sm text-slate-600">
                {summary.overdue_count > summary.overdue_tasks.length
                  ? `Showing the ${formatCount(summary.overdue_tasks.length)} oldest of ${formatCount(summary.overdue_count)}`
                  : "Oldest due first"}
              </p>
            )}
          </header>
          {summary.overdue_tasks.length ? <ul className="divide-y border-t">
            {summary.overdue_tasks.map((task) => (
              <li key={task.id} className="px-3 py-3 sm:px-5">
                <p className="break-words text-sm font-medium text-slate-950">{task.body}</p>
                <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <Link href={`/crm/sales-demo?deal=${task.deal_id}`} className="min-w-0 break-words rounded-sm text-sm text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">{task.deal_title}</Link>
                  <time dateTime={task.due_on} className="rounded-md bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-800">Due {formatDate(task.due_on)}</time>
                </div>
              </li>
            ))}
          </ul> : (
            <div className="flex items-center gap-3 border-t px-3 py-5 sm:px-5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-700">
                <CalendarCheck className="h-5 w-5" aria-hidden />
              </span>
              <p className="text-sm text-slate-600">No overdue follow-ups.</p>
            </div>
          )}
          {summary.overdue_tasks.length > 0 && (
            <footer className="border-t bg-slate-50 px-3 py-2 sm:px-5">
              <Link href="/crm/sales-demo/tasks#demo-overdue" className="inline-flex min-h-9 items-center gap-1.5 rounded-sm text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
                View overdue tasks <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </footer>
          )}
        </section>
      </div>
    </div>
  );
}
