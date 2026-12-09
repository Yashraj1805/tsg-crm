"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import * as Drawer from "@radix-ui/react-dialog";
import {
  BrainCircuit,
  CheckSquare,
  Columns3,
  FileSpreadsheet,
  GitBranch,
  Hand,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings2,
  UserCircle2,
  Users,
  UsersRound,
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

const GROUPS: { label: string; items: Item[] }[] = [
  {
    label: "Workspace",
    items: [
      { href: "/crm", label: "Dashboard", icon: LayoutDashboard, exact: true, show: always },
      { href: "/crm/leads", label: "Leads", icon: Users, show: always },
      { href: "/crm/board", label: "Pipeline board", icon: Columns3, show: always },
      { href: "/crm/tasks", label: "My tasks", icon: CheckSquare, show: worksLeads },
      { href: "/crm/customers", label: "Customers", icon: UsersRound, show: always },
    ],
  },
  {
    label: "Operations",
    items: [
      { href: "/crm/handoffs", label: "Needs a person", icon: Hand, show: (r) => worksLeads(r) || seesTeamOrMore(r) },
      { href: "/crm/ai", label: "AI control room", icon: BrainCircuit, show: seesTeamOrMore },
      {
        href: "/crm/import",
        label: "Import",
        icon: FileSpreadsheet,
        show: (r) => isAdminRole(r) || ["sales_manager", "marketing", "team_lead"].includes(r),
      },
      { href: "/crm/sales-demo", label: "Sales demo", icon: GitBranch, show: always },
      { href: "/crm/settings", label: "Settings", icon: Settings2, show: isAdminRole },
    ],
  },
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
        aria-current={active ? "page" : undefined}
        onClick={() => setOpen(false)}
        className={cn(
          "flex min-h-10 items-center gap-3 rounded-lg border border-transparent px-3 py-2 text-sm font-medium transition-colors",
          active ? "border-primary/10 bg-secondary font-semibold text-primary" : "text-slate-600 hover:bg-slate-100 hover:text-foreground"
        )}
      >
        <Icon className="h-4 w-4 shrink-0" aria-hidden />
        {item.label}
      </Link>
    );
  };

  const brand = (
    <Link href="/crm" onClick={() => setOpen(false)} className="flex min-w-0 items-center gap-2.5">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-xs font-bold text-white">TSG</span>
      <span className="text-base font-semibold tracking-tight">TSG CRM</span>
    </Link>
  );

  const menu = (
    <>
      <div className="px-3 pb-1 pt-4">
        {role === "group_admin" ? (
          <CompanySwitcher companies={companies} value={activeCompanyId} />
        ) : (
          <p className="rounded-lg border bg-background px-3 py-2 text-sm font-medium">{company?.name ?? "All companies"}</p>
        )}
      </div>
      <nav aria-label="Main navigation" className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {GROUPS.map(({ label, items }) => (
          <div key={label}>
            <p className="mb-1.5 px-3 text-xs font-semibold text-muted-foreground">{label}</p>
            <div className="space-y-0.5">{items.filter((item) => item.show(role)).map(link)}</div>
          </div>
        ))}
      </nav>
      <div className="flex items-center gap-1 border-t p-3">
        <Link
          href="/crm/account"
          onClick={() => setOpen(false)}
          aria-current={pathname === "/crm/account" ? "page" : undefined}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2 text-xs text-muted-foreground hover:bg-secondary"
        >
          <UserCircle2 className="size-5 shrink-0 text-primary" aria-hidden />
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-foreground">{name}</span>
            {ROLE_LABELS[role]}
          </span>
        </Link>
        <form action={signOut}>
          <Button variant="ghost" size="icon" type="submit" aria-label="Sign out" title="Sign out">
            <LogOut className="size-4" aria-hidden />
          </Button>
        </form>
      </div>
    </>
  );

  return (
    <>
      <Drawer.Root open={open} onOpenChange={setOpen}>
        <div className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b bg-white px-4 lg:hidden">
          {brand}
          <div className="flex items-center gap-1">
            <NotificationBell notifications={notifications} />
            <Drawer.Trigger asChild>
              <Button variant="ghost" size="icon" aria-label="Open navigation"><Menu aria-hidden /></Button>
            </Drawer.Trigger>
          </div>
        </div>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-40 bg-slate-950/45" />
          <Drawer.Content className="fixed inset-y-0 left-0 z-50 flex w-[min(19rem,90vw)] flex-col bg-white shadow-xl">
            <Drawer.Title className="sr-only">CRM navigation</Drawer.Title>
            <Drawer.Description className="sr-only">Switch companies or open a CRM page.</Drawer.Description>
            <div className="flex h-16 shrink-0 items-center justify-between border-b px-4">
              {brand}
              <Drawer.Close asChild>
                <Button variant="ghost" size="icon" aria-label="Close navigation"><X aria-hidden /></Button>
              </Drawer.Close>
            </div>
            {menu}
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r bg-white lg:flex">
        <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b px-4">
          {brand}
          <NotificationBell notifications={notifications} />
        </div>
        {menu}
      </aside>
    </>
  );
}
