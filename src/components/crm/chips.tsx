import { Bot, Flame, User } from "lucide-react";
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
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed bg-white px-6 py-12 text-center">
      <p className="font-medium text-slate-700">{title}</p>
      {children && <div className="mt-1 text-sm text-slate-500">{children}</div>}
    </div>
  );
}
