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
    <div className="overflow-x-auto rounded-xl border bg-white">
      <table className="w-full text-sm">
        <thead className="border-b bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-3 py-2.5">Lead</th>
            <th className="px-3 py-2.5">Customer</th>
            {showCompany && <th className="px-3 py-2.5">Co.</th>}
            <th className="px-3 py-2.5">Pipeline / stage</th>
            <th className="px-3 py-2.5">Temp.</th>
            <th className="px-3 py-2.5" title="0-100, from buying signals and how reachable they are">Score</th>
            <th className="px-3 py-2.5">Handled by</th>
            {showHandoffReason ? (
              <th className="px-3 py-2.5">Why a person</th>
            ) : (
              <th className="px-3 py-2.5">Source</th>
            )}
            <th className="px-3 py-2.5">Next follow-up</th>
            <th className="px-3 py-2.5">Created</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((l) => {
            const stage = ix.stage.get(l.stage_id);
            const owner = l.owner_id ? ix.person.get(l.owner_id)?.full_name : null;
            const ai = l.ai_agent_id ? ix.ai.get(l.ai_agent_id)?.name : null;
            const overdue = l.next_followup_at && new Date(l.next_followup_at) < new Date() && l.stage_category === "open";
            return (
              <tr key={l.id} className="hover:bg-slate-50">
                <td className="whitespace-nowrap px-3 py-2.5">
                  <Link href={`/crm/leads/${l.id}`} className="font-medium text-primary hover:underline">
                    {l.lead_no}
                  </Link>
                  {l.enquiry_count > 1 && (
                    <span className="ml-1.5 text-xs text-slate-400" title="Repeat enquiries merged into this lead">
                      ×{l.enquiry_count}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <div className="font-medium text-slate-800">{l.customer?.full_name ?? "—"}</div>
                  <div className="text-xs text-slate-500">{displayPhone(l.customer?.phone)}</div>
                </td>
                {showCompany && (
                  <td className="px-3 py-2.5 text-xs font-semibold text-slate-500">
                    {ix.company.get(l.company_id)?.code}
                  </td>
                )}
                <td className="px-3 py-2.5">
                  <div className="mb-1 text-xs text-slate-500">{ix.pipeline.get(l.pipeline_id)?.name}</div>
                  {stage && <StageChip name={stage.name} category={l.stage_category} />}
                  <div className="mt-0.5 text-xs text-slate-400" title="Time since this lead entered its current stage">
                    {relativeTime(l.stage_changed_at)} in stage
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  <TemperatureChip value={l.temperature} />
                </td>
                <td className="px-3 py-2.5">
                  <ScoreBar score={l.score} />
                </td>
                <td className="px-3 py-2.5">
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
                <td className="max-w-56 px-3 py-2.5 text-slate-600">
                  {showHandoffReason ? (
                    <span className="truncate">{l.handoff_reason}</span>
                  ) : (
                    <>
                      <div className="truncate">{l.source_id ? ix.source.get(l.source_id)?.name : "—"}</div>
                      {l.campaign && <div className="truncate text-xs text-slate-400">{l.campaign}</div>}
                    </>
                  )}
                </td>
                <td className={`whitespace-nowrap px-3 py-2.5 ${overdue ? "font-medium text-red-600" : "text-slate-600"}`}>
                  {l.stage_category === "open" ? relativeTime(l.next_followup_at) : "—"}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-slate-500">{formatDateTime(l.created_at)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
