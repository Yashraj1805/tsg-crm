"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/types/crm";
import { cn } from "@/lib/utils";

/**
 * Runs a server action in a transition and toasts the result. The actions
 * revalidate their paths, so the page re-renders with fresh data on its own.
 */
export function useAction() {
  const [pending, start] = useTransition();
  function run<T>(
    fn: () => Promise<ActionResult<T>>,
    opts: { success?: string; onDone?: (data: T | undefined) => void } = {}
  ) {
    start(async () => {
      try {
        const r = await fn();
        if (!r.ok) {
          toast.error(r.error);
          return;
        }
        if (opts.success) toast.success(opts.success);
        opts.onDone?.(r.data);
      } catch {
        toast.error("Something went wrong. Try again.");
      }
    });
  }
  return { pending, run };
}

export function Section({
  title,
  description,
  actions,
  children,
  className,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-xl border bg-white", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-4 sm:px-5">
          <div>
            {title && <h2 className="text-base font-semibold text-foreground">{title}</h2>}
            {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("block space-y-1", className)}>
      <span className="text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-slate-400">{hint}</span>}
    </label>
  );
}

export const inputCls =
  "h-10 w-full rounded-lg border border-input bg-white px-3 text-sm text-foreground focus:border-primary disabled:bg-slate-50 disabled:text-slate-500";

export function TextInput({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(inputCls, className)} />;
}

export function NativeSelect({
  className,
  options,
  placeholder,
  ...props
}: Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "children"> & {
  options: { value: string; label: string }[];
  placeholder?: string;
}) {
  return (
    <select {...props} className={cn(inputCls, "pr-6", className)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Check({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: React.ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
      <input
        type="checkbox"
        className="h-4 w-4 rounded border-slate-300 accent-primary"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

/** Small on/off pill for "active" columns. */
export function ActiveToggle({
  active,
  onToggle,
  disabled,
  labels = ["Active", "Inactive"],
}: {
  active: boolean;
  onToggle?: () => void;
  disabled?: boolean;
  labels?: [string, string];
}) {
  const cls = cn(
    "chip",
    active ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-slate-100 text-slate-500 ring-slate-200"
  );
  if (!onToggle) return <span className={cls}>{active ? labels[0] : labels[1]}</span>;
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled}
      title={active ? "Click to deactivate" : "Click to activate"}
      className={cn(cls, "hover:opacity-80 disabled:opacity-50")}
    >
      {active ? labels[0] : labels[1]}
    </button>
  );
}

/** Pick several values from a short list, as toggle chips. */
export function MultiPick({
  options,
  value,
  onChange,
  empty = "Nothing to pick.",
}: {
  options: { value: string; label: string }[];
  value: string[];
  onChange: (v: string[]) => void;
  empty?: string;
}) {
  if (options.length === 0) return <p className="text-xs text-slate-400">{empty}</p>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
            className={cn(
              "rounded-md px-2 py-0.5 text-xs ring-1 ring-inset",
              on
                ? "bg-primary text-primary-foreground ring-primary"
                : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export { th, td } from "./styles";
