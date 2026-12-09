import { Bot, Flame, Inbox, User } from "lucide-react";
import { ACTOR_LABELS, ACTOR_STYLES, CATEGORY_STYLES, TEMPERATURE_STYLES } from "@/lib/constants";
import type { ActorType, StageCategory, Temperature } from "@/lib/types/crm";
import { cn } from "@/lib/utils";

export function StageChip({ name, category }: { name: string; category: StageCategory }) {
  return <span className={cn("chip", CATEGORY_STYLES[category])}>{name}</span>;
}

export function TemperatureChip({ value }: { value: Temperature | null }) {
  if (!value) return <span className="text-xs text-slate-400">—</span>;
  return (
    <span className={cn("chip capitalize", TEMPERATURE_STYLES[value])}>
      {value === "hot" && <Flame className="h-3 w-3" />}
      {value}
    </span>
  );
}

/** Who is working the lead now: an AI agent or a person. */
export function HandlerChip({ handler, label }: { handler: ActorType; label?: string | null }) {
  const Icon = handler === "human" ? User : Bot;
  return (
    <span className={cn("chip", ACTOR_STYLES[handler])}>
      <Icon className="h-3 w-3" />
      {label ?? ACTOR_LABELS[handler]}
    </span>
  );
}

export function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 border-b pb-5">
      <div>
        <h1 className="break-words text-[1.75rem] font-semibold leading-tight text-foreground sm:text-[2rem]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-white px-5 py-10 text-center">
      <span className="mx-auto mb-3 grid size-10 place-items-center rounded-lg bg-secondary text-primary"><Inbox className="size-5" aria-hidden /></span>
      <p className="font-semibold text-foreground">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-muted-foreground">{children}</div>}
    </div>
  );
}

/** Lead score 0-100 as a number and a short bar. */
export function ScoreBar({ score }: { score: number | null }) {
  if (score === null) return <span className="text-xs text-slate-400">—</span>;
  const tone = score >= 70 ? "bg-red-500" : score >= 40 ? "bg-amber-500" : "bg-slate-300";
  return (
    <span className="inline-flex items-center gap-1.5" title={`Lead score ${score}/100`}>
      <span className="w-6 text-right text-xs tabular-nums text-slate-700">{score}</span>
      <span className="h-1.5 w-10 rounded-full bg-slate-100">
        <span className={cn("block h-1.5 rounded-full", tone)} style={{ width: `${Math.max(4, score)}%` }} />
      </span>
    </span>
  );
}
