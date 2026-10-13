"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";

export type SearchableGroup = {
  label: string;
  options: { value: string; label: string }[];
};

/**
 * A select you can type into.
 *
 * A native <select> cannot hold a search box, and these lists are long:
 * Dubai's activity sheet runs to hundreds of rows and Hanoi's to a hundred
 * and fifty. Scrolling a list that long to find "Burj Khalifa 148 Floor
 * Prime Time" is slower than typing four letters of it.
 *
 * Deliberately small. It is a button, a filter and a list -- no portal, no
 * virtualisation, no keyboard grid. The lists are long but not enormous, and
 * every extra mechanism here is another thing that can trap focus on a form
 * people use all day.
 */
export function SearchableSelect({
  value,
  onChange,
  groups,
  placeholder = "Select…",
  emptyLabel = "Nothing matches that.",
  className,
  title,
}: {
  value: string;
  onChange: (value: string) => void;
  groups: SearchableGroup[];
  placeholder?: string;
  emptyLabel?: string;
  className?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  const current = useMemo(() => {
    for (const g of groups) {
      const hit = g.options.find((o) => o.value === value);
      if (hit) return hit.label;
    }
    return "";
  }, [groups, value]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return groups;
    return groups
      .map((g) => ({
        ...g,
        options: g.options.filter((o) => o.label.toLowerCase().includes(needle)),
      }))
      .filter((g) => g.options.length > 0);
  }, [groups, q]);

  // Close on a click elsewhere or on Escape. Without the first, the panel
  // sits open behind whatever the person clicked next.
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  // The search box is the point of opening it, so it takes the caret.
  useEffect(() => {
    if (open) field.current?.focus();
    else setQ("");
  }, [open]);

  return (
    <div ref={box} className={cn("relative", className)}>
      <button
        type="button"
        title={title}
        onClick={() => setOpen((o) => !o)}
        className="flex h-9 w-full items-center gap-2 rounded-md border border-slate-200 bg-white px-2 text-left text-sm"
      >
        <span className={cn("min-w-0 flex-1 truncate", !current && "text-slate-500")}>
          {current || placeholder}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
      </button>

      {open ? (
        <div className="absolute z-50 mt-1 w-full min-w-[18rem] rounded-lg border bg-white shadow-lg">
          <div className="relative border-b p-2">
            <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              ref={field}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Type to search…"
              className="h-8 w-full rounded-md border border-slate-200 pl-8 pr-2 text-sm outline-none focus:border-primary"
            />
          </div>

          <div className="max-h-72 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-slate-500">
                {emptyLabel}
              </p>
            ) : (
              filtered.map((g) => (
                <div key={g.label || "—"}>
                  {g.label ? (
                    <div className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      {g.label}
                    </div>
                  ) : null}
                  {g.options.map((o) => (
                    <button
                      key={o.value}
                      type="button"
                      onClick={() => {
                        onChange(o.value);
                        setOpen(false);
                      }}
                      className={cn(
                        "flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-muted",
                        o.value === value && "bg-primary/5 font-medium text-primary"
                      )}
                    >
                      <Check
                        className={cn(
                          "h-3.5 w-3.5 shrink-0",
                          o.value === value ? "opacity-100" : "opacity-0"
                        )}
                      />
                      <span className="min-w-0 flex-1">{o.label}</span>
                    </button>
                  ))}
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
