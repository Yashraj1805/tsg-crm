import Link from "next/link";
import { ArrowLeft, CalendarDays, CalendarClock, CircleAlert } from "lucide-react";
import { z } from "zod";
import { Empty, PageHeader } from "@/components/crm/chips";
import { DemoFollowUpDoneButton } from "@/components/crm/demo-follow-up-done-button";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { DEMO_SALES_OWNERS, type DemoSalesOwner } from "@/lib/demo-sales";
import { decodeCursor, encodeCursor } from "@/lib/pagination";
import { createClient } from "@/lib/supabase/server";
import { cn, embed, formatDate, formatDateKeyIST } from "@/lib/utils";

const path = "/crm/sales-demo/tasks";
const pageSize = 25;
const taskCursor = z.object({ t: z.string().date(), id: z.string().uuid() });
const sections = [
  { id: "overdue", label: "Overdue", icon: CircleAlert, color: "text-rose-700", empty: "No overdue follow-ups." },
  { id: "today", label: "Today", icon: CalendarClock, color: "text-blue-700", empty: "No follow-ups due today." },
  { id: "upcoming", label: "Upcoming", icon: CalendarDays, color: "text-slate-600", empty: "No upcoming follow-ups." },
] as const;

type TaskDeal = { title: string; owner_key: DemoSalesOwner | null };
type Task = {
  id: string;
  deal_id: string;
  body: string;
  due_on: string;
  deal: TaskDeal | TaskDeal[] | null;
};

export default async function DemoTasksPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const supabase = await createClient();
  const { data: workspace, error } = await supabase.from("demo_sales_workspaces")
    .select("id").eq("owner_id", user.id).maybeSingle();

  let content;
  if (error) content = <Empty title="Could not load My Tasks">Refresh the page to try again.</Empty>;
  else if (!workspace) content = <Empty title="Open your Sales demo first">
    <Link className="text-primary hover:underline" href="/crm/sales-demo">Go to Sales demo</Link>
  </Empty>;
  else {
    const params = await searchParams;
    const today = formatDateKeyIST();
    const groups = await Promise.all(sections.map(async (section) => {
      const raw = params[section.id];
      const cursor = taskCursor.safeParse(decodeCursor(typeof raw === "string" ? raw : null));
      let query = supabase.from("demo_sales_deal_activity")
        .select("id,deal_id,body,due_on,deal:demo_sales_deals!inner(title,owner_key)")
        .eq("workspace_id", workspace.id).eq("kind", "task").is("completed_at", null)
        .order("due_on").order("id").limit(pageSize + 1);
      if (section.id === "overdue") query = query.lt("due_on", today);
      else if (section.id === "today") query = query.eq("due_on", today);
      else query = query.gt("due_on", today);
      if (cursor.success) {
        const { t, id } = cursor.data;
        query = query.or(`due_on.gt.${t},and(due_on.eq.${t},id.gt.${id})`);
      }
      const result = await query;
      const rows = (result.data ?? []) as Task[];
      const tasks = rows.slice(0, pageSize);
      const last = tasks.at(-1);
      return { ...section, tasks, error: result.error, hasCursor: cursor.success,
        nextCursor: last && rows.length > pageSize ? encodeCursor({ t: last.due_on, id: last.id }) : null };
    }));

    content = <div className="max-w-5xl space-y-5">
      {groups.map((group) => (
        <section key={group.id} aria-labelledby={`demo-${group.id}`} className="overflow-hidden rounded-xl border bg-white">
          <h2 id={`demo-${group.id}`} className="flex items-center gap-2 px-4 py-3 font-semibold">
            <group.icon className={cn("h-4 w-4", group.color)} aria-hidden />{group.label}
          </h2>
          {group.error ? <p className="border-t px-4 py-4 text-sm text-destructive">Could not load these follow-ups.</p> : group.tasks.length === 0
            ? <p className="border-t px-4 py-4 text-sm text-slate-600">{group.hasCursor ? "No more follow-ups on this page." : group.empty}</p>
            : <ul className="divide-y border-t">
              {group.tasks.map((task) => {
                const deal = embed<TaskDeal>(task.deal);
                return (
                  <li key={task.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-medium">{task.body}</p>
                      <p className="mt-1 break-words text-xs text-slate-600">
                        <Link className="font-medium text-primary hover:underline" href={`/crm/sales-demo?deal=${task.deal_id}`}>
                          {deal?.title ?? "View deal"}
                        </Link>
                        {deal?.owner_key && <> · {DEMO_SALES_OWNERS[deal.owner_key]}</>}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <time dateTime={task.due_on} className={cn("text-xs tabular-nums", group.color)}>{formatDate(task.due_on)}</time>
                      <DemoFollowUpDoneButton dealId={task.deal_id} taskId={task.id} title={task.body} />
                    </div>
                  </li>
                );
              })}
            </ul>}
          {(group.hasCursor || group.nextCursor) && <div className="flex gap-4 border-t px-4 py-3 text-sm">
            {group.hasCursor && <Link className="text-primary hover:underline" href={`${path}#demo-${group.id}`}>First page</Link>}
            {group.nextCursor && <Link className="text-primary hover:underline"
              href={`${path}?${group.id}=${group.nextCursor}#demo-${group.id}`}>More {group.label.toLowerCase()} tasks</Link>}
          </div>}
        </section>
      ))}
    </div>;
  }

  return (
    <>
      <PageHeader title="My Tasks" description="Open follow-ups in your Sales demo. Dates use IST.">
        <Button asChild variant="outline"><Link href="/crm/sales-demo"><ArrowLeft className="h-4 w-4" /> Back to pipeline</Link></Button>
      </PageHeader>
      {content}
    </>
  );
}
