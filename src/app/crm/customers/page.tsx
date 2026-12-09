import Link from "next/link";
import { ArrowUpRight, ChevronRight, Search, UserRound } from "lucide-react";
import { activeCompanyId, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { cursorFilter, decodeCursor, encodeCursor } from "@/lib/pagination";
import type { Customer } from "@/lib/types/crm";
import { displayPhone, formatDate } from "@/lib/utils";
import { Empty, PageHeader } from "@/components/crm/chips";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const PAGE = 50;

/** Mirrors normalize_phone() in the schema. Null when it cannot be a phone. */
function normalizePhone(raw: string): string | null {
  const d = raw.replace(/\D/g, "");
  if (!d) return null;
  if (d.length === 10 && /^[6-9]/.test(d)) return `+91${d}`;
  if (d.length === 11 && /^0[6-9]/.test(d)) return `+91${d.slice(1)}`;
  if (d.length === 12 && /^91[6-9]/.test(d)) return `+${d}`;
  if (d.length >= 8 && d.length <= 15 && /^\s*(\+|00)/.test(raw)) return `+${d.replace(/^00/, "")}`;
  return null;
}

type Row = Pick<Customer, "id" | "full_name" | "phone" | "city" | "dnd" | "created_at">;

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; cursor?: string }>;
}) {
  const s = await requireUser();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 100);
  const company = await activeCompanyId(s);
  const supabase = await createClient();

  // RLS already limits everyone but the group admin to customers their
  // company has dealt with; the group admin narrows by the company picked.
  const byCompany = s.profile.role === "group_admin" && company !== null;
  let query = supabase
    .from("customers")
    .select(`id, full_name, phone, city, dnd, created_at${byCompany ? ", customer_companies!inner(company_id)" : ""}`);
  if (byCompany) query = query.eq("customer_companies.company_id", company);

  const digits = q.replace(/\D/g, "");
  const isPhone = digits.length >= 7;
  const phone = isPhone ? normalizePhone(q) : null;
  const cursor = q ? null : decodeCursor(sp.cursor);

  let rows: Row[] = [];
  let next: string | null = null;
  let error: string | null = null;

  if (isPhone && !phone) {
    error = "That doesn't look like a complete phone number.";
  } else {
    let result;
    if (phone) {
      result = await query.eq("phone", phone).limit(PAGE);
    } else if (q) {
      // name_key = lower(full_name), indexed for prefix matches.
      const like = q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`) + "%";
      result = await query.like("name_key", like).order("name_key").limit(PAGE);
    } else {
      if (cursor) query = query.or(cursorFilter(cursor));
      result = await query
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(PAGE + 1);
    }
    const { data, error: err } = result;
    if (err) error = err.message;
    rows = ((data ?? []) as unknown as Row[]).map(({ id, full_name, phone, city, dnd, created_at }) => ({
      id,
      full_name,
      phone,
      city,
      dnd,
      created_at,
    }));
    if (!q && rows.length > PAGE) {
      rows = rows.slice(0, PAGE);
      const last = rows[rows.length - 1];
      next = encodeCursor({ t: last.created_at, id: last.id });
    }
  }

  return (
    <div>
      <PageHeader
        title="Customers"
        description="Search by phone number or the start of a customer’s name."
      />

      <form method="get" className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border bg-white p-4">
        <div className="w-full max-w-xl space-y-1.5 sm:flex-1">
          <label htmlFor="customer-search" className="block text-sm font-semibold">Search customers</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input id="customer-search" name="q" defaultValue={q} placeholder="Name or phone number" className="pl-10" autoComplete="off" />
          </div>
        </div>
        <Button type="submit">Search</Button>
        {q && (
          <Button variant="ghost" asChild>
            <Link href="/crm/customers">Clear</Link>
          </Button>
        )}
      </form>

      {error ? (
        <Empty title="Couldn't search">{error}</Empty>
      ) : rows.length === 0 ? (
        <Empty title={q ? "No customer matches that" : cursor ? "No more customers" : "No customers yet"}>
          {q && !isPhone && "Name search matches the start of the name. Try the phone number instead."}
        </Empty>
      ) : (
        <section aria-label="Customer directory" className="overflow-hidden rounded-xl border bg-white">
          <div aria-hidden className="hidden grid-cols-[minmax(0,2fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,.8fr)_minmax(0,.85fr)] gap-3 border-b bg-background px-4 py-3 text-xs font-semibold text-muted-foreground md:grid">
            <span>Customer</span><span>Phone</span><span>City</span><span>Added</span><span>Contact status</span>
          </div>
          <ul className="divide-y">
            {rows.map((customer) => (
              <li key={customer.id} className="grid grid-cols-2 items-start gap-x-3 gap-y-2 px-4 py-3 text-sm md:grid-cols-[minmax(0,2fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,.8fr)_minmax(0,.85fr)] md:items-center">
                <div className="col-span-2 flex min-w-0 items-center gap-3 md:col-span-1">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-secondary text-primary"><UserRound className="size-4" aria-hidden /></span>
                  <Link href={`/crm/customers/${customer.id}`} prefetch={false} className="inline-flex min-w-0 items-start gap-1 font-semibold text-primary hover:underline">
                    <span className="break-words">{customer.full_name || "Unnamed customer"}</span><ArrowUpRight className="mt-0.5 size-4 shrink-0" aria-hidden />
                  </Link>
                </div>
                <div className="min-w-0 break-words tabular-nums"><span className="block text-xs text-muted-foreground md:sr-only">Phone</span>{displayPhone(customer.phone)}</div>
                <div className="min-w-0 break-words"><span className="block text-xs text-muted-foreground md:sr-only">City</span>{customer.city ?? "—"}</div>
                <div className="min-w-0 text-slate-600"><span className="block text-xs text-muted-foreground md:sr-only">Added</span><time dateTime={customer.created_at}>{formatDate(customer.created_at)}</time></div>
                <div className="min-w-0">
                  {customer.dnd && <span className="inline-block rounded-md bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700">Do not contact</span>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className="text-slate-500">
          {q && rows.length === PAGE ? `Showing the first ${PAGE} matches. Narrow the search to see others.` : ""}
        </span>
        <div className="flex gap-2">
          {cursor && (
            <Button variant="outline" size="sm" asChild>
              <Link href="/crm/customers">First page</Link>
            </Button>
          )}
          {next && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/crm/customers?cursor=${next}`}>
                Next page <ChevronRight />
              </Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
