import type { Metadata } from "next";
import { activeCompanyId, requireAdmin } from "@/lib/auth";
import { getCompanyConfig } from "@/lib/crm-data";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/crm/chips";
import { KnowledgeManager, type KnowledgeRow } from "@/components/ai/knowledge-manager";
import { PickCompany } from "../_shared";

export const metadata: Metadata = { title: "Knowledge base" };

export default async function KnowledgePage() {
  const s = await requireAdmin();
  const companyId = await activeCompanyId(s);
  if (!companyId) return <PickCompany title="Knowledge base" description="Manage the information AI agents use." />;
  const cfg = await getCompanyConfig(companyId);
  const supabase = await createClient();
  const { data } = await supabase.from("knowledge_items").select("*").eq("company_id", companyId).order("kind").order("sort").order("title");

  return (
    <>
      <PageHeader
        title="Knowledge base"
        description="What the AI chatbot and callers may tell customers. If it isn't here, the AI says a person will share it — it never guesses a price."
      />
      <KnowledgeManager
        items={(data ?? []) as KnowledgeRow[]}
        models={cfg.models.filter((m) => m.company_id === companyId).map((m) => ({ id: m.id, label: `${m.make} ${m.model}` }))}
      />
    </>
  );
}
