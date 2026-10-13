import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getCompanyConfig } from "@/lib/crm-data";
import type { Integration } from "@/lib/types/crm";
import { formatDateTime } from "@/lib/utils";
import { PageHeader } from "@/components/crm/chips";
import { IntegrationsManager } from "@/components/settings/integrations-manager";
import { ConnectGuide } from "@/components/settings/connect-guide";
import { Section } from "@/components/settings/ui";
import { td, th } from "@/components/settings/styles";
import { PickCompany, settingsScope } from "../_shared";

type QueueRow = {
  id: number;
  received_at: string;
  status: "pending" | "done" | "duplicate" | "failed";
  error: string | null;
  lead_id: string | null;
  integration_id: string | null;
};

const STATUS_STYLES: Record<QueueRow["status"], string> = {
  pending: "bg-amber-50 text-amber-700 ring-amber-200",
  done: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  duplicate: "bg-sky-50 text-sky-700 ring-sky-200",
  failed: "bg-rose-50 text-rose-700 ring-rose-200",
};

export default async function IntegrationsSettingsPage() {
  const { companyId } = await settingsScope();
  const title = "Integrations";
  if (!companyId) return <PickCompany title={title} description="API keys for lead sources and AI agents." />;

  const supabase = await createClient();
  const [cfg, intRes, queueRes] = await Promise.all([
    getCompanyConfig(companyId),
    supabase
      .from("integrations")
      .select(
        "id, company_id, name, provider, purpose, key_prefix, default_source_id, default_pipeline_kind, ai_agent_id, active, last_used_at, created_at"
      )
      .eq("company_id", companyId)
      .order("created_at", { ascending: false }),
    supabase
      .from("intake_queue")
      .select("id, received_at, status, error, lead_id, integration_id")
      .eq("company_id", companyId)
      .order("received_at", { ascending: false })
      .limit(50),
  ]);

  const integrations = (intRes.data ?? []) as Integration[];
  const queue = (queueRes.data ?? []) as QueueRow[];
  const intName = new Map(integrations.map((i) => [i.id, i.name]));
  const company = cfg.companies.find((c) => c.id === companyId);

  return (
    <>
      <PageHeader
        title={title}
        description={`API keys for ${company?.name ?? "this company"}'s lead sources and AI agents. Keys are stored only as a hash.`}
      />
      <div className="space-y-6">
        <IntegrationsManager
          integrations={integrations}
          sources={cfg.sources.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` }))}
          agents={cfg.aiAgents
            .filter((a) => a.company_id === null || a.company_id === companyId)
            .map((a) => ({ value: a.id, label: a.name }))}
        />

        <ConnectGuide />

        <Section title="Recent intake" description="The last 50 leads received through the intake API.">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className={th()}>Received</th>
                  <th className={th()}>Integration</th>
                  <th className={th()}>Status</th>
                  <th className={th()}>Lead</th>
                  <th className={th()}>Error</th>
                </tr>
              </thead>
              <tbody>
                {queue.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-sm text-slate-500">
                      Nothing received yet.
                    </td>
                  </tr>
                )}
                {queue.map((q) => (
                  <tr key={q.id} className="border-t">
                    <td className={td("whitespace-nowrap text-slate-600")}>{formatDateTime(q.received_at)}</td>
                    <td className={td("text-slate-600")}>
                      {q.integration_id ? intName.get(q.integration_id) ?? "—" : "—"}
                    </td>
                    <td className={td()}>
                      <span className={`chip capitalize ${STATUS_STYLES[q.status]}`}>{q.status}</span>
                    </td>
                    <td className={td()}>
                      {q.lead_id ? (
                        <Link href={`/crm/leads/${q.lead_id}`} className="text-primary hover:underline">
                          Open lead
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className={td("max-w-md truncate text-xs text-rose-700")} title={q.error ?? undefined}>
                      {q.error ?? ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      </div>
    </>
  );
}
