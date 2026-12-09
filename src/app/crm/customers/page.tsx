import Link from "next/link";
import { ChevronRight, Search } from "lucide-react";
import { activeCompanyId, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { cursorFilter, decodeCursor, encodeCursor } from "@/lib/pagination";
import type { Customer } from "@/lib/types/crm";
import { displayPhone, formatDate } from "@/lib/utils";
import { Empty, PageHeader } from "@/components/crm/chips";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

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

      <form method="get" className="mb-4 flex max-w-2xl flex-wrap items-center gap-2 rounded-xl border bg-white p-3">
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input name="q" defaultValue={q} aria-label="Search customers" placeholder="Name or phone number" className="pl-10" autoComplete="off" />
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
        <div className="overflow-hidden rounded-xl border bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="h-10 px-3">Name</TableHead>
                <TableHead className="h-10 px-3">Phone</TableHead>
                <TableHead className="h-10 px-3">City</TableHead>
                <TableHead className="h-10 px-3">Created</TableHead>
                <TableHead className="h-10 px-3 text-right">DND</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="px-3 py-2.5">
                    <Link href={`/crm/customers/${c.id}`} className="font-medium text-slate-900 hover:text-primary">
                      {c.full_name || <span className="text-slate-400">Unnamed</span>}
                    </Link>
                  </TableCell>
                  <TableCell className="px-3 py-2.5 tabular-nums">{displayPhone(c.phone)}</TableCell>
                  <TableCell className="px-3 py-2.5 text-slate-600">{c.city ?? "—"}</TableCell>
                  <TableCell className="px-3 py-2.5 text-slate-500">{formatDate(c.created_at)}</TableCell>
                  <TableCell className="px-3 py-2.5 text-right">
                    {c.dnd && <span className="chip bg-rose-50 text-rose-700 ring-rose-200">DND</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <div className="mt-4 flex items-center justify-between text-sm">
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
