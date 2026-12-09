import Link from "next/link";
import { ArrowUpRight, BookOpen, Bot, GitBranch, KeyRound, Radio, UsersRound, Workflow } from "lucide-react";
import { PageHeader } from "@/components/crm/chips";
import { requireAdmin } from "@/lib/auth";

const sections = [
  { href: "team", title: "Team & pools", description: "Manage staff and lead assignment pools.", icon: UsersRound },
  { href: "pipelines", title: "Pipelines", description: "Configure pipelines, stages and stage reasons.", icon: GitBranch },
  { href: "sources", title: "Lead sources", description: "Manage the sources used to track enquiries.", icon: Radio },
  { href: "automation", title: "Automation", description: "Set up workflow rules and follow-ups.", icon: Workflow },
  { href: "ai", title: "AI & calling", description: "Manage AI agents and call outcome rules.", icon: Bot },
  { href: "knowledge", title: "Knowledge base", description: "Manage the information AI agents use.", icon: BookOpen },
  { href: "integrations", title: "Integrations", description: "Manage connections and API keys.", icon: KeyRound },
];

export default async function SettingsIndex() {
  await requireAdmin();

  return (
    <>
      <PageHeader title="Settings" description="Manage your company’s CRM setup." />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {sections.map(({ href, title, description, icon: Icon }) => (
          <Link key={href} href={`/crm/settings/${href}`} className="group flex gap-3 rounded-xl border bg-white p-4 hover:border-primary/40">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-secondary text-primary"><Icon className="size-5" aria-hidden /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold group-hover:text-primary">{title}</span>
              <span className="mt-1 block text-sm text-muted-foreground">{description}</span>
            </span>
            <ArrowUpRight className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" aria-hidden />
          </Link>
        ))}
      </div>
    </>
  );
}
