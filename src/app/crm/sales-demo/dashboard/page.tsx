import Link from "next/link";
import { ArrowRight, CheckSquare, Columns3 } from "lucide-react";
import { Empty, PageHeader } from "@/components/crm/chips";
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
      <PageHeader title="Sales dashboard" description="Deals and follow-ups in your private Sales demo.">
        <Button asChild variant="outline"><Link href="/crm/sales-demo"><Columns3 className="h-4 w-4" /> Pipeline</Link></Button>
        <Button asChild variant="outline"><Link href="/crm/sales-demo/tasks"><CheckSquare className="h-4 w-4" /> My Tasks</Link></Button>
      </PageHeader>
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
  const count = (stage: string) => summary.stage_values
    .filter((item) => stage === "open" ? item.stage !== "won" && item.stage !== "lost" : item.stage === stage)
    .reduce((total, item) => total + item.deal_count, 0);
  const metrics = [
    { label: "Open deals", value: count("open"), accent: "border-t-sky-500" },
    { label: "Won deals", value: count("won"), accent: "border-t-emerald-500" },
    { label: "Lost deals", value: count("lost"), accent: "border-t-slate-400" },
    { label: "Overdue tasks", value: summary.overdue_count, accent: "border-t-rose-500" },
  ];
  const currencies = SALES_CURRENCIES.filter((currency) =>
    summary.stage_values.some((row) => row.currency === currency && row.total_amount !== null));
  const money = new Map(currencies.map((currency) =>
    [currency, new Intl.NumberFormat("en-IN", { style: "currency", currency })]));

  return (
    <div className="space-y-6">
      <dl aria-label="Sales totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map(({ label, value, accent }) => (
          <div key={label} className={cn("rounded-lg border border-t-2 bg-white px-4 py-3", accent)}>
            <dt className="text-sm text-slate-600">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{formatCount(value)}</dd>
          </div>
        ))}
      </dl>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-labelledby="pipeline-value-title" className="min-w-0 overflow-hidden rounded-xl border bg-white">
          <header className="px-4 py-4">
            <h2 id="pipeline-value-title" className="font-semibold">Pipeline value by stage</h2>
            <p className="mt-1 text-xs text-slate-600">Values use the original deal currency.</p>
          </header>
          <div className="overflow-x-auto">
            <table aria-labelledby="pipeline-value-title" className="w-full whitespace-nowrap border-t text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th scope="col" className="px-4 py-2.5 text-left font-medium">Stage</th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">Deals</th>
                  {currencies.length > 0 ? currencies.map((currency) => (
                    <th key={currency} scope="col" className="px-4 py-2.5 text-right font-medium">{currency}</th>
                  )) : <th scope="col" className="px-4 py-2.5 text-right font-medium">Value</th>}
                </tr>
              </thead>
              <tbody className="divide-y border-t">
                {SALES_STAGES.map((stage) => (
                  <tr key={stage.id}>
                    <th scope="row" className="px-4 py-3 text-left font-medium">
                      <span className={cn("mr-2 inline-block h-2 w-2 rounded-full", stage.dot)} aria-hidden />
                      {stage.label}
                    </th>
                    <td className="px-4 py-3 text-right tabular-nums">{formatCount(count(stage.id))}</td>
                    {currencies.length > 0 ? currencies.map((currency) => {
                      const total = summary.stage_values.find((row) => row.stage === stage.id && row.currency === currency)?.total_amount;
                      return <td key={currency} className="px-4 py-3 text-right tabular-nums">{total == null ? "—" : money.get(currency)?.format(total)}</td>;
                    }) : <td className="px-4 py-3 text-right">—</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section aria-labelledby="overdue-follow-ups-title" className="overflow-hidden rounded-xl border bg-white">
          <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
            <h2 id="overdue-follow-ups-title" className="font-semibold">Overdue follow-ups</h2>
            <Link href="/crm/sales-demo/tasks#demo-overdue" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
              My Tasks <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </header>
          {summary.overdue_tasks.length ? <ul className="divide-y border-t">
            {summary.overdue_tasks.map((task) => (
              <li key={task.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-medium">{task.body}</p>
                  <Link href={`/crm/sales-demo?deal=${task.deal_id}`} className="break-words text-xs text-primary hover:underline">{task.deal_title}</Link>
                </div>
                <time dateTime={task.due_on} className="text-xs text-rose-700">{formatDate(task.due_on)}</time>
              </li>
            ))}
          </ul> : <p className="border-t px-4 py-4 text-sm text-slate-600">No overdue follow-ups.</p>}
        </section>
      </div>
    </div>
  );
}
