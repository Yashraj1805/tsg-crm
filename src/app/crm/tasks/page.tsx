import Link from "next/link";
import { Bot, Cog } from "lucide-react";
import { activeCompanyId, requireUser, type SessionUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getCompanyConfig } from "@/lib/crm-data";
import { seesTeamOrMore } from "@/lib/roles";
import type { ActorType, Task } from "@/lib/types/crm";
import { cn, embed, formatCount, formatDateTime, relativeTime, titleCase } from "@/lib/utils";
import { Empty, PageHeader } from "@/components/crm/chips";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TaskDoneButton } from "@/components/tasks/task-done-button";

const BUCKET = 100;
const DONE_SHOWN = 20;
const IST_OFFSET_MS = 330 * 60_000;

type TaskRow = Pick<Task, "id" | "title" | "kind" | "due_at" | "created_via" | "assignee_id" | "lead_id" | "completed_at"> & {
  lead: unknown;
};
type LeadEmbed = { id: string; lead_no: string; customer: unknown };

const SELECT =
  "id, title, kind, due_at, created_via, assignee_id, lead_id, completed_at, lead:leads(id, lead_no, customer:customers(full_name))";

/** Start of tomorrow in IST, as a UTC instant. */
function endOfTodayIST(now: number): Date {
  const ist = new Date(now + IST_OFFSET_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + 1) - IST_OFFSET_MS);
}

/** Company-wide (or branch) roles see the whole team; mirrors lead_scope(). */
function teamScope(s: SessionUser): "company" | "branch" | "reports" {
  const r = s.profile.role;
  if (["group_admin", "company_admin", "marketing", "viewer", "accounts"].includes(r)) return "company";
  if (r === "sales_manager") return s.profile.branch_id ? "branch" : "company";
  return "reports";
}

function CreatedVia({ via }: { via: ActorType }) {
  if (via === "human") return null;
  const ai = via === "ai_chatbot" || via === "ai_caller";
  return (
    <span
      className={cn(
        "chip",
        ai ? "bg-violet-50 text-violet-700 ring-violet-200" : "bg-teal-50 text-teal-700 ring-teal-200"
      )}
    >
      {ai ? <Bot className="h-3 w-3" /> : <Cog className="h-3 w-3" />}
      {ai ? "AI" : "Automation"}
    </span>
  );
}

function TaskTable({
  rows,
  now,
  people,
  showAssignee,
  done,
}: {
  rows: TaskRow[];
  now: number;
  people: Map<string, string>;
  showAssignee: boolean;
  done?: boolean;
}) {
  const th = "h-9 px-3";
  const td = "px-3 py-2";
  return (
    <Table className="min-w-[35rem]" aria-label={done ? "Completed tasks" : "Open tasks"}>
      <TableHeader>
        <TableRow>
          <TableHead className={th}>Task</TableHead>
          <TableHead className={th}>Kind</TableHead>
          <TableHead className={th}>{done ? "Completed" : "Due"}</TableHead>
          <TableHead className={th}>Lead</TableHead>
          {showAssignee && <TableHead className={th}>Assignee</TableHead>}
          {!done && <TableHead className={th} />}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((t) => {
          const lead = embed<LeadEmbed>(t.lead);
          const customer = lead ? embed<{ full_name: string | null }>(lead.customer) : null;
          const when = done ? t.completed_at : t.due_at;
          return (
            <TableRow key={t.id}>
              <TableCell className={td}>
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{t.title}</span>
                  <CreatedVia via={t.created_via} />
                </span>
              </TableCell>
              <TableCell className={`${td} text-slate-600`}>{titleCase(t.kind)}</TableCell>
              <TableCell className={`${td} whitespace-nowrap`}>
                {formatDateTime(when)}
                <span className="ml-2 text-xs text-slate-500">{relativeTime(when, now)}</span>
              </TableCell>
              <TableCell className={td}>
                {lead ? (
                  <Link href={`/crm/leads/${lead.id}`} className="hover:underline">
                    <span className="font-medium text-primary">{lead.lead_no}</span>
                    {customer?.full_name && <span className="ml-2 text-slate-600">{customer.full_name}</span>}
                  </Link>
                ) : (
                  <span className="text-slate-400">—</span>
                )}
              </TableCell>
              {showAssignee && (
                <TableCell className={td}>
                  {(t.assignee_id && people.get(t.assignee_id)) || <span className="text-slate-400">—</span>}
                </TableCell>
              )}
              {!done && (
                <TableCell className={`${td} text-right`}>
                  <TaskDoneButton taskId={t.id} />
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function Bucket({
  title,
  tone,
  rows,
  ...rest
}: {
  title: string;
  tone: string;
  rows: TaskRow[];
  now: number;
  people: Map<string, string>;
  showAssignee: boolean;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="rounded-xl border bg-white">
      <h2 className="flex items-center gap-2 px-4 pt-4 text-base font-semibold">
        <span className={tone}>{title}</span>
        <span className="font-normal text-slate-400">
          {rows.length >= BUCKET ? `first ${BUCKET}` : formatCount(rows.length)}
        </span>
      </h2>
      <div className="mt-2">
        <TaskTable rows={rows} {...rest} />
      </div>
    </section>
  );
}

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const s = await requireUser();
  const sp = await searchParams;
  const canTeam = seesTeamOrMore(s.profile.role);
  const view = canTeam && sp.view === "team" ? "team" : "mine";

  const supabase = await createClient();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const tomorrowIso = endOfTodayIST(now).toISOString();

  const company = await activeCompanyId(s);
  const cfg = await getCompanyConfig(company);
  const people = new Map(cfg.staff.map((p) => [p.id, p.full_name]));

  // Whose open tasks this view covers. null = everyone in scope (RLS still
  // limits it to tasks on leads this person can see).
  let assignees: string[] | null = [s.id];
  let teamCompany: string | null = null;
  if (view === "team") {
    const scope = teamScope(s);
    if (scope === "company") {
      assignees = null;
      teamCompany = company;
    } else {
      assignees = cfg.staff
        .filter(
          (p) =>
            p.active &&
            p.id !== s.id &&
            (p.manager_id === s.id || (scope === "branch" && p.branch_id === s.profile.branch_id))
        )
        .map((p) => p.id);
    }
  }

  const open = () => {
    let q = supabase.from("tasks").select(SELECT).eq("status", "open");
    if (assignees) q = q.in("assignee_id", assignees);
    else q = q.not("assignee_id", "is", null).neq("assignee_id", s.id);
    if (teamCompany) q = q.eq("company_id", teamCompany);
    return q;
  };

  const noTeam = assignees !== null && assignees.length === 0;
  const empty = { data: [] as TaskRow[], error: null };
  const [overdue, today, upcoming, completed] = noTeam
    ? [empty, empty, empty, empty]
    : await Promise.all([
        open().lt("due_at", nowIso).order("due_at", { ascending: true }).limit(BUCKET),
        open().gte("due_at", nowIso).lt("due_at", tomorrowIso).order("due_at", { ascending: true }).limit(BUCKET),
        open().gte("due_at", tomorrowIso).order("due_at", { ascending: true }).limit(BUCKET),
        view === "mine"
          ? supabase
              .from("tasks")
              .select(SELECT)
              .eq("assignee_id", s.id)
              .eq("status", "done")
              .order("completed_at", { ascending: false })
              .limit(DONE_SHOWN)
          : Promise.resolve(empty),
      ]);

  const rows = (r: { data: unknown }) => (r.data ?? []) as TaskRow[];
  const o = rows(overdue);
  const t = rows(today);
  const u = rows(upcoming);
  const c = rows(completed);
  const error = overdue.error ?? today.error ?? upcoming.error;
  const showAssignee = view === "team";
  const shared = { now, people, showAssignee };

  const tab = (key: "mine" | "team", label: string) => (
    <Link
      href={key === "team" ? "/crm/tasks?view=team" : "/crm/tasks"}
      className={cn(
        "rounded-full px-4 py-1.5 text-sm font-medium",
        view === key ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
      )}
    >
      {label}
    </Link>
  );

  return (
    <div>
      <PageHeader
        title={view === "team" ? "Team tasks" : "My tasks"}
        description={
          view === "team"
            ? "Open follow-ups of the people you look after."
            : "Your open follow-ups. Due times are in IST."
        }
      >
        {canTeam && (
          <nav aria-label="Task assignment" className="inline-flex rounded-lg border bg-white p-1">
            {tab("mine", "Mine")}
            {tab("team", "Team")}
          </nav>
        )}
      </PageHeader>

      {error ? (
        <Empty title="Couldn't load tasks">{error.message}</Empty>
      ) : noTeam ? (
        <Empty title="Nobody reports to you">Tasks of people whose manager you are show up here.</Empty>
      ) : o.length + t.length + u.length === 0 ? (
        <Empty title="No open tasks">{view === "mine" ? "You're all caught up." : "Your team is all caught up."}</Empty>
      ) : (
        <div className="space-y-6">
          <Bucket title="Overdue" tone="text-rose-700" rows={o} {...shared} />
          <Bucket title="Today" tone="text-slate-800" rows={t} {...shared} />
          <Bucket title="Upcoming" tone="text-slate-600" rows={u} {...shared} />
        </div>
      )}

      {view === "mine" && c.length > 0 && (
        <details className="mt-6 rounded-xl border bg-white">
          <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold text-slate-700">
            Recently completed <span className="font-normal text-slate-400">last {DONE_SHOWN}</span>
          </summary>
          <TaskTable rows={c} done {...shared} />
        </details>
      )}
    </div>
  );
}
