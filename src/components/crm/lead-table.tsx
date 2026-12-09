import Link from "next/link";
import type { ConfigIndex } from "@/lib/crm-data";
import type { LeadRow } from "@/lib/leads-query";
import { displayPhone, formatDateTime, relativeTime } from "@/lib/utils";
import { HandlerChip, ScoreBar, StageChip, TemperatureChip } from "@/components/crm/chips";

/** The lead table used by the leads list and the handoff queue. */
export function LeadTable({
  rows,
  ix,
  showCompany,
  showHandoffReason,
}: {
  rows: LeadRow[];
  ix: ConfigIndex;
  showCompany: boolean;
  showHandoffReason?: boolean;
}) {
  return (
    <div role="region" aria-label={showHandoffReason ? "Lead handoffs" : "Leads table"} tabIndex={0} className="overflow-x-auto rounded-xl border bg-white focus-visible:-outline-offset-2">
      <table role="table" className="w-full text-sm md:min-w-[55rem]">
        <thead role="rowgroup" className="sr-only border-b bg-background text-left text-xs font-semibold text-slate-600 md:not-sr-only">
          <tr role="row">
            <th scope="col" className="sticky left-0 bg-background px-3 py-2.5">Lead / customer</th>
            {showCompany && <th scope="col" className="px-3 py-2.5">Company</th>}
            <th scope="col" className="px-3 py-2.5">Pipeline / stage</th>
            <th scope="col" className="px-3 py-2.5">Temperature</th>
            <th scope="col" className="px-3 py-2.5" title="0-100, from buying signals and how reachable they are">Score</th>
            <th scope="col" className="px-3 py-2.5">Handled by</th>
            {showHandoffReason ? (
              <th scope="col" className="px-3 py-2.5">Why a person</th>
            ) : (
              <th scope="col" className="px-3 py-2.5">Source</th>
            )}
            <th scope="col" className="px-3 py-2.5">Next follow-up</th>
            <th scope="col" className="px-3 py-2.5">Created</th>
          </tr>
        </thead>
        <tbody role="rowgroup" className="block divide-y md:table-row-group">
          {rows.map((l) => {
            const stage = ix.stage.get(l.stage_id);
            const owner = l.owner_id ? ix.person.get(l.owner_id)?.full_name : null;
            const ai = l.ai_agent_id ? ix.ai.get(l.ai_agent_id)?.name : null;
            const overdue = l.next_followup_at && new Date(l.next_followup_at) < new Date() && l.stage_category === "open";
            return (
              <tr key={l.id} role="row" className="grid grid-cols-2 gap-x-4 px-4 pb-2 hover:bg-slate-50 md:table-row md:p-0">
                <td role="cell" className="col-span-2 min-w-0 border-b py-3 md:sticky md:left-0 md:min-w-40 md:border-0 md:bg-white md:px-3 md:py-2.5 md:shadow-[1px_0_0_hsl(var(--border))]">
                  <Link href={`/crm/leads/${l.id}`} className="font-medium text-primary hover:underline">
                    {l.customer?.full_name || (l.customer?.phone ? displayPhone(l.customer.phone) : "Unnamed customer")}
                  </Link>
                  <div className="text-xs text-slate-500">{l.lead_no}{l.customer?.full_name && l.customer?.phone ? ` · ${displayPhone(l.customer.phone)}` : ""}</div>
                  {l.enquiry_count > 1 && (
                    <span className="ml-1.5 text-xs text-slate-400" title="Repeat enquiries merged into this lead">
                      ×{l.enquiry_count}
                    </span>
                  )}
                </td>
                {showCompany && (
                  <td role="cell" className="min-w-0 py-2 text-xs font-semibold text-slate-500 md:px-3 md:py-2.5">
                    <span aria-hidden="true" className="mb-0.5 block text-xs font-medium text-muted-foreground md:hidden">Company</span>
                    {ix.company.get(l.company_id)?.code}
                  </td>
                )}
                <td role="cell" className="min-w-0 py-2 md:px-3 md:py-2.5">
                  <span aria-hidden="true" className="mb-0.5 block text-xs font-medium text-muted-foreground md:hidden">Stage</span>
                  <div className="mb-1 text-xs text-slate-500">{ix.pipeline.get(l.pipeline_id)?.name}</div>
                  {stage && <StageChip name={stage.name} category={l.stage_category} />}
                  <div className="mt-0.5 text-xs text-slate-400" title="Time since this lead entered its current stage">
                    {relativeTime(l.stage_changed_at)} in stage
                  </div>
                </td>
                <td role="cell" className="min-w-0 py-2 md:px-3 md:py-2.5">
                  <span aria-hidden="true" className="mb-0.5 block text-xs font-medium text-muted-foreground md:hidden">Temperature</span>
                  <TemperatureChip value={l.temperature} />
                </td>
                <td role="cell" className="min-w-0 py-2 md:px-3 md:py-2.5">
                  <span aria-hidden="true" className="mb-0.5 block text-xs font-medium text-muted-foreground md:hidden">Score</span>
                  <ScoreBar score={l.score} />
                </td>
                <td role="cell" className="min-w-0 py-2 md:px-3 md:py-2.5">
                  <span aria-hidden="true" className="mb-0.5 block text-xs font-medium text-muted-foreground md:hidden">Handled by</span>
                  {l.handler === "human" ? (
                    owner ? (
                      <span className="text-slate-700">{owner}</span>
                    ) : (
                      <span className="text-xs text-amber-600">Unassigned</span>
                    )
                  ) : (
                    <HandlerChip handler={l.handler} label={ai} />
                  )}
                </td>
                <td role="cell" className="min-w-0 py-2 text-slate-600 md:max-w-56 md:px-3 md:py-2.5">
                  <span aria-hidden="true" className="mb-0.5 block text-xs font-medium text-muted-foreground md:hidden">{showHandoffReason ? "Why a person" : "Source"}</span>
                  {showHandoffReason ? (
                    <span className="break-words">{l.handoff_reason}</span>
                  ) : (
                    <>
                      <div className="break-words md:truncate">{l.source_id ? ix.source.get(l.source_id)?.name : "—"}</div>
                      {l.campaign && <div className="break-words text-xs text-slate-500 md:truncate">{l.campaign}</div>}
                    </>
                  )}
                </td>
                <td role="cell" className={`min-w-0 py-2 md:whitespace-nowrap md:px-3 md:py-2.5 ${overdue ? "font-medium text-red-600" : "text-slate-600"}`}>
                  <span aria-hidden="true" className="mb-0.5 block text-xs font-medium text-muted-foreground md:hidden">Next follow-up</span>
                  {l.stage_category === "open" ? relativeTime(l.next_followup_at) : "—"}
                </td>
                <td role="cell" className="min-w-0 py-2 text-slate-600 md:whitespace-nowrap md:px-3 md:py-2.5">
                  <span aria-hidden="true" className="mb-0.5 block text-xs font-medium text-muted-foreground md:hidden">Created</span>
                  {formatDateTime(l.created_at)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
