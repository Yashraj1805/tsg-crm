import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** ₹15,00,000 -- Indian grouping. */
export function formatINR(amount: number | null | undefined) {
  if (amount === null || amount === undefined) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

/** 7,80,000 */
export function formatCount(n: number | null | undefined) {
  return new Intl.NumberFormat("en-IN").format(n ?? 0);
}

const IST = "Asia/Kolkata";

const istDateKey = new Intl.DateTimeFormat("en-CA", {
  timeZone: IST,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Calendar date for comparing date-only due dates in IST. */
export function formatDateKeyIST(date = new Date()) {
  const parts = istDateKey.formatToParts(date);
  const value = (type: "year" | "month" | "day") => parts.find((part) => part.type === type)?.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function formatDate(date: string | null | undefined) {
  if (!date) return "—";
  return new Date(date).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: IST,
  });
}

export function formatDateTime(date: string | null | undefined) {
  if (!date) return "—";
  return new Date(date).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: IST,
  });
}

/** "in 5 min", "2 h ago", "3 d ago". */
export function relativeTime(date: string | null | undefined, now = Date.now()) {
  if (!date) return "—";
  const diff = new Date(date).getTime() - now;
  const abs = Math.abs(diff);
  const min = Math.round(abs / 60000);
  const label =
    min < 1 ? "now" : min < 60 ? `${min} min` : min < 60 * 24 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} d`;
  if (label === "now") return label;
  return diff > 0 ? `in ${label}` : `${label} ago`;
}

export function initials(name: string | null | undefined) {
  if (!name) return "?";
  return name
    .split(" ")
    .filter(Boolean)
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export function titleCase(s: string) {
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** +919810000001 -> 98100 00001 for Indian numbers; anything else as stored. */
export function displayPhone(phone: string | null | undefined) {
  if (!phone) return "—";
  const m = /^\+91(\d{5})(\d{5})$/.exec(phone);
  return m ? `${m[1]} ${m[2]}` : phone;
}

/**
 * An embedded relation from a Supabase select ("customer:customers(...)").
 * Without generated types the client can't tell to-one from to-many, so it
 * types every embed as an array; at runtime a to-one embed is an object.
 */
export function embed<T>(v: unknown): T | null {
  return ((Array.isArray(v) ? v[0] : v) ?? null) as T | null;
}
