"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Bot,
  BookOpen,
  BrainCircuit,
  Building2,
  CheckSquare,
  Columns3,
  FileSpreadsheet,
  GitBranch,
  Hand,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Radio,
  UserCog,
  Users,
  UsersRound,
  Workflow,
  X,
} from "lucide-react";
import { signOut } from "@/lib/actions/auth-actions";
import { ROLE_LABELS, isAdminRole, seesTeamOrMore, worksLeads } from "@/lib/roles";
import type { AppRole, Company, Notification } from "@/lib/types/crm";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { CompanySwitcher } from "@/components/crm/company-switcher";
import { NotificationBell } from "@/components/crm/notification-bell";

type Item = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  exact?: boolean;
  show: (role: AppRole) => boolean;
};

const always = () => true;

const MAIN: Item[] = [
  { href: "/crm", label: "Dashboard", icon: LayoutDashboard, exact: true, show: always },
  { href: "/crm/handoffs", label: "Needs a person", icon: Hand, show: (r) => worksLeads(r) || seesTeamOrMore(r) },
  { href: "/crm/ai", label: "AI control room", icon: BrainCircuit, show: seesTeamOrMore },
  { href: "/crm/leads", label: "Leads", icon: Users, show: always },
  { href: "/crm/board", label: "Pipeline board", icon: Columns3, show: always },
  { href: "/crm/sales-demo", label: "Sales demo", icon: GitBranch, show: always },
  { href: "/crm/tasks", label: "My tasks", icon: CheckSquare, show: worksLeads },
  { href: "/crm/customers", label: "Customers", icon: UsersRound, show: always },
  {
    href: "/crm/import",
    label: "Import",
    icon: FileSpreadsheet,
    show: (r) => isAdminRole(r) || ["sales_manager", "marketing", "team_lead"].includes(r),
  },
];

const SETTINGS: Item[] = [
  { href: "/crm/settings/team", label: "Team & pools", icon: UserCog, show: isAdminRole },
  { href: "/crm/settings/pipelines", label: "Pipelines", icon: GitBranch, show: isAdminRole },
  { href: "/crm/settings/sources", label: "Lead sources", icon: Radio, show: isAdminRole },
  { href: "/crm/settings/automation", label: "Automation", icon: Workflow, show: isAdminRole },
  { href: "/crm/settings/ai", label: "AI & calling", icon: Bot, show: isAdminRole },
  { href: "/crm/settings/knowledge", label: "Knowledge base", icon: BookOpen, show: isAdminRole },
  { href: "/crm/settings/integrations", label: "Integrations", icon: KeyRound, show: isAdminRole },
];

export function Sidebar({
  name,
  role,
  company,
  companies,
  activeCompanyId,
  notifications,
}: {
  name: string;
  role: AppRole;
  company: Company | null;
  companies: Company[];
  activeCompanyId: string | null;
  notifications: Notification[];
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const link = (item: Item) => {
    const active = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(item.href + "/");
    const Icon = item.icon;
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={() => setOpen(false)}
        className={cn(
          "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
          active ? "bg-primary text-primary-foreground" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        )}
      >
        <Icon className="h-4 w-4 shrink-0" />
        {item.label}
      </Link>
    );
  };

  const settings = SETTINGS.filter((i) => i.show(role));

  const inner = (
    <div className="flex h-full flex-col gap-5 p-4">
      <div className="flex items-center justify-between">
        <Link href="/crm" onClick={() => setOpen(false)} className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-xs font-bold text-white">
            TSG
          </span>
          <div className="leading-tight">
            <div className="text-sm font-semibold">TSG CRM</div>
            <div className="text-xs text-slate-500">{company?.name ?? "All companies"}</div>
          </div>
        </Link>
        <NotificationBell notifications={notifications} />
      </div>

      {role === "group_admin" && <CompanySwitcher companies={companies} value={activeCompanyId} />}

      <nav className="-mr-2 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-2">
        {MAIN.filter((i) => i.show(role)).map(link)}
        {settings.length > 0 && (
          <>
            <div className="mt-4 flex items-center gap-2 px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
              <Building2 className="h-3.5 w-3.5" /> Settings
            </div>
            {settings.map(link)}
          </>
        )}
      </nav>

      <div className="space-y-1 border-t border-slate-200 pt-4">
        <Link
          href="/crm/account"
          onClick={() => setOpen(false)}
          className="block rounded-lg px-3 py-2 text-xs text-slate-500 hover:bg-slate-100"
        >
          <span className="block font-medium text-slate-800">{name}</span>
          {ROLE_LABELS[role]}
        </Link>
        <form action={signOut}>
          <Button variant="ghost" className="w-full justify-start gap-3 px-3 text-slate-600" type="submit">
            <LogOut className="h-4 w-4" /> Sign out
          </Button>
        </form>
      </div>
    </div>
  );

  return (
    <>
      <div className="sticky top-0 z-30 flex items-center justify-between border-b bg-white/90 px-4 py-3 backdrop-blur md:hidden">
        <Link href="/crm" className="text-sm font-semibold">
          TSG CRM
        </Link>
        <div className="flex items-center gap-1">
          <NotificationBell notifications={notifications} />
          <Button variant="ghost" size="icon" onClick={() => setOpen((v) => !v)} aria-label="Menu">
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
        </div>
      </div>
      {open && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-0 h-full w-72 bg-white shadow-xl">{inner}</div>
        </div>
      )}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r bg-white md:block">{inner}</aside>
    </>
  );
}
