import Link from "next/link";
import { Bot, CalendarClock, Cog } from "lucide-react";
import { activeCompanyId, requireUser, type SessionUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { seesTeamOrMore } from "@/lib/roles";
import type { ActorType, Task } from "@/lib/types/crm";
import { cn, embed, formatCount, formatDateTime, relativeTime, titleCase } from "@/lib/utils";
import { Empty, PageHeader } from "@/components/crm/chips";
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

function TaskList({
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
  return (
    <ul aria-label={done ? "Completed tasks" : "Open tasks"} className="divide-y">
      {rows.map((task) => {
        const lead = embed<LeadEmbed>(task.lead);
        const customer = lead ? embed<{ full_name: string | null }>(lead.customer) : null;
        const when = done ? task.completed_at : task.due_at;
        const timing = when && (done ? "Completed" : "Due");
        const assignee = showAssignee && task.assignee_id ? people.get(task.assignee_id) : null;

        return (
          <li key={task.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 px-4 py-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] md:items-center">
            <div className="min-w-0">
              <p className="break-words text-sm font-semibold">{task.title}</p>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <span>{titleCase(task.kind)}</span><CreatedVia via={task.created_via} />
                {lead && <Link href={`/crm/leads/${lead.id}`} prefetch={false} className="min-w-0 break-words font-medium text-primary hover:underline">{customer?.full_name ? `${customer.full_name} · ` : ""}{lead.lead_no}</Link>}
              </div>
              {assignee && <p className="mt-1 break-words text-xs text-muted-foreground">Assigned to {assignee}</p>}
            </div>
            <div className="col-span-2 row-start-2 min-w-0 text-xs text-muted-foreground md:col-span-1 md:row-start-auto">
              {when && <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1"><CalendarClock className="size-3.5 shrink-0" aria-hidden />{timing} <time dateTime={when} className="text-slate-700">{formatDateTime(when)}</time><span>({relativeTime(when, now)})</span></p>}
            </div>
            {!done && <div className="col-start-2 row-start-1 md:col-start-3"><TaskDoneButton taskId={task.id} /></div>}
          </li>
        );
      })}
    </ul>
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
  return (
    <section className="overflow-hidden rounded-xl border bg-white">
      <h2 className="flex items-center gap-2 border-b px-4 py-3 text-base font-semibold">
        <span className={tone}>{title}</span>
        <span className="rounded-md bg-secondary px-2 py-0.5 text-xs font-medium text-primary">
          {rows.length >= BUCKET ? `first ${BUCKET}` : formatCount(rows.length)}
        </span>
      </h2>
      {rows.length ? <TaskList rows={rows} {...rest} /> : <p className="px-4 py-4 text-sm text-muted-foreground">{title === "Today" ? "No tasks due today." : `No ${title.toLowerCase()} tasks.`}</p>}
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
  let teamLookupError = false;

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
      let team = supabase.from("profiles").select("id").eq("active", true).neq("id", s.id);
      if (company) team = team.eq("company_id", company);
      team = scope === "branch"
        ? team.or(`manager_id.eq.${s.id},branch_id.eq.${s.profile.branch_id}`)
        : team.eq("manager_id", s.id);
      const { data, error } = await team;
      teamLookupError = Boolean(error);
      assignees = (data ?? []).map((person) => person.id);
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
  const error = teamLookupError || overdue.error || today.error || upcoming.error;
  const showAssignee = view === "team";
  const displayedAssignees = [...new Set([...o, ...t, ...u].flatMap((task) => task.assignee_id ? [task.assignee_id] : []))];
  const { data: peopleRows } = showAssignee && displayedAssignees.length
    ? await supabase.from("profiles").select("id, full_name").in("id", displayedAssignees)
    : { data: [] };
  const people = new Map<string, string>((peopleRows ?? []).map((person) => [person.id, person.full_name]));
  const shared = { now, people, showAssignee };

  const tab = (key: "mine" | "team", label: string) => (
    <Link
      href={key === "team" ? "/crm/tasks?view=team" : "/crm/tasks"}
      aria-current={view === key ? "page" : undefined}
      className={cn(
        "rounded-md px-4 py-1.5 text-sm font-semibold",
        view === key ? "bg-secondary text-primary" : "text-slate-500 hover:text-slate-800"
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
        <Empty title="Couldn't load tasks">Reload the page to try again.</Empty>
      ) : noTeam ? (
        <Empty title="Nobody reports to you">Tasks of people whose manager you are show up here.</Empty>
      ) : (
        <div className="space-y-4">
          <Bucket title="Overdue" tone="text-rose-700" rows={o} {...shared} />
          <Bucket title="Today" tone="text-foreground" rows={t} {...shared} />
          <Bucket title="Upcoming" tone="text-foreground" rows={u} {...shared} />
        </div>
      )}

      {view === "mine" && c.length > 0 && (
        <details className="mt-6 rounded-xl border bg-white">
          <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold text-slate-700">
            Recently completed <span className="font-normal text-slate-400">last {DONE_SHOWN}</span>
          </summary>
          <TaskList rows={c} done {...shared} />
        </details>
      )}
    </div>
  );
}
