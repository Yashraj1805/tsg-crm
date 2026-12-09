import { cn } from "@/lib/utils";

/**
 * Dense table cell classes matching the lead lists. Plain functions in a
 * module without "use client", so server pages can call them too.
 */
export function th(className?: string) {
  return cn("px-3 py-2 text-left text-xs font-semibold text-slate-600", className);
}

export function td(className?: string) {
  return cn("px-3 py-2 align-middle", className);
}
