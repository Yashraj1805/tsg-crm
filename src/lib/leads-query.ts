import "server-only";

import { createClient } from "@/lib/supabase/server";
import { compareNewestFirst, cursorFilter, decodeCursor, encodeCursor } from "@/lib/pagination";
import { normalizePhone } from "@/lib/phone";
import type { Lead } from "@/lib/types/crm";

export type LeadRow = Lead & { customer: { full_name: string | null; phone: string } | null };

export type LeadFilters = {
  company?: string;
  pipeline?: string;
  stage?: string;
  status?: string; // open | won | lost | junk | all
  temp?: string;
  handler?: string; // ai | human
  owner?: string; // me | none | <uuid>
  source?: string;
  campaign?: string;
  q?: string;
  sort?: string; // "score" = hottest first (top page only)
  cursor?: string;
};

const UUID = /^[0-9a-f-]{36}$/i;
export const PAGE_SIZE = 50;

type LeadPageResult = { rows: LeadRow[]; next: string | null; error?: "timeout" | "query" };

const LEAD_COLUMNS =
  "id, lead_no, company_id, branch_id, pipeline_id, stage_id, stage_category, stage_reason_id, customer_id, source_id, campaign, temperature, score, interest_model_id, handler, ai_agent_id, owner_id, needs_human, handoff_reason, attempts, enquiry_count, next_followup_at, last_activity_at, stage_changed_at, created_at, customer:customers(full_name, phone)";

/**
 * One page of leads for the list screen.
 *
 * Every filter maps to an indexed column, the order is (created_at desc, id
 * desc) and paging is by cursor, so page 1 and page 500 cost the same.
 */
export async function fetchLeadPage(
  companyId: string | null,
  userId: string,
  f: LeadFilters,
  visibleCompanyIds: string[]
): Promise<LeadPageResult> {
  const supabase = await createClient();
  const term = f.q?.trim();
  const phone = term ? normalizePhone(term) : null;
  let customerId: string | undefined;
  if (phone) {
    const { data, error } = await supabase.from("customers").select("id").eq("phone", phone).maybeSingle();
    if (error) return leadQueryFailure(error);
    if (!data) return { rows: [], next: null };
    customerId = data.id;
  }

  const baseQuery = (scope: string | null) => {
    let q = supabase.from("leads").select(LEAD_COLUMNS);
    if (scope) q = q.eq("company_id", scope);
    if (f.pipeline && UUID.test(f.pipeline)) q = q.eq("pipeline_id", f.pipeline);
    if (f.stage && UUID.test(f.stage)) q = q.eq("stage_id", f.stage);
    const status = f.status ?? "open";
    if (["open", "won", "lost", "junk"].includes(status)) q = q.eq("stage_category", status);
    if (f.temp && ["hot", "warm", "cold"].includes(f.temp)) q = q.eq("temperature", f.temp);
    if (f.handler === "ai") q = q.neq("handler", "human");
    if (f.handler === "human") q = q.eq("handler", "human");
    if (f.owner === "me") q = q.eq("owner_id", userId);
    else if (f.owner === "none") q = q.is("owner_id", null);
    else if (f.owner && UUID.test(f.owner)) q = q.eq("owner_id", f.owner);
    if (f.source && UUID.test(f.source)) q = q.eq("source_id", f.source);
    if (f.campaign) q = q.eq("campaign", f.campaign);
    if (customerId) q = q.eq("customer_id", customerId);
    else if (term) q = q.eq("lead_no", term.toUpperCase());
    return q;
  };

  // Hottest first: the top of the list is what matters, so one page, no cursor
  // (served by leads_score_idx for open leads).
  if (f.sort === "score") {
    const { data, error } = await baseQuery(companyId)
      .order("score", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(PAGE_SIZE);
    if (error) return leadQueryFailure(error);
    return { rows: (data ?? []) as unknown as LeadRow[], next: null };
  }

  // Stuck longest in their current stage first -- same one-page shape as
  // the "hottest first" sort above, for triage rather than deep paging.
  if (f.sort === "stuck") {
    const { data, error } = await baseQuery(companyId).order("stage_changed_at", { ascending: true }).limit(PAGE_SIZE);
    if (error) return leadQueryFailure(error);
    return { rows: (data ?? []) as unknown as LeadRow[], next: null };
  }

  const cursor = decodeCursor(f.cursor);
  // The company-prefixed index can serve each slice even for the group-wide list.
  // A unique lead number or phone already has a selective lookup.
  const scopes = !companyId && !term && visibleCompanyIds.length ? visibleCompanyIds : [companyId];
  const results = await Promise.all(scopes.map((scope) => {
    const q = baseQuery(scope);
    return (cursor ? q.or(cursorFilter(cursor)) : q)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(PAGE_SIZE + 1);
  }));
  const failure = results.find((result) => result.error)?.error;
  if (failure) return leadQueryFailure(failure);

  const rows = results.flatMap((result) => (result.data ?? []) as unknown as LeadRow[]);
  if (scopes.length > 1) rows.sort(compareNewestFirst);
  const more = rows.length > PAGE_SIZE;
  const page = more ? rows.slice(0, PAGE_SIZE) : rows;
  const last = page[page.length - 1];
  return { rows: page, next: more && last ? encodeCursor({ t: last.created_at, id: last.id }) : null };
}

function leadQueryFailure(error: { code: string; message: string }): LeadPageResult {
  console.error("Lead list query failed", { code: error.code, message: error.message });
  const failure = error.code === "57014" ? "timeout" : "query";
  return { rows: [], next: null, error: failure };
}

/**
 * Campaign values in use, for the leads list's filter dropdown. Campaign is
 * free text (bulk imports like Exchange set it to a Bitrix landing-page
 * name per deal), not a lookup table, so this samples the most recent leads
 * rather than a true distinct-over-everything scan -- the high-volume tags
 * that matter for filtering (Free Service, Paid Service, Capture, Insurance
 * Renewal, ...) are common enough to always surface here.
 */
export async function fetchDistinctCampaigns(companyId: string | null): Promise<string[]> {
  const supabase = await createClient();
  let q = supabase.from("leads").select("campaign").not("campaign", "is", null).order("created_at", { ascending: false }).limit(3000);
  if (companyId) q = q.eq("company_id", companyId);
  const { data } = await q;
  return [...new Set((data ?? []).map((r) => r.campaign as string))].sort((a, b) => a.localeCompare(b));
}
