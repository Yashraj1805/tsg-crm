import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { activeCompanyId, requireUser } from "@/lib/auth";
import { getCompanyConfig } from "@/lib/crm-data";
import { PageHeader } from "@/components/crm/chips";
import { ChatSimulator } from "@/components/ai/chat-simulator";

export const metadata: Metadata = { title: "Chatbot demo" };

export default async function ChatDemoPage() {
  const s = await requireUser();
  if (process.env.DEMO_MODE !== "1") redirect("/crm/ai");
  const companyId = await activeCompanyId(s);
  const cfg = await getCompanyConfig(companyId);

  return (
    <>
      <PageHeader
        title="Chatbot demo"
        description="Type as a customer on WhatsApp or the website. The bot answers from the knowledge base, opens or updates the lead, and hands over to a person when needed."
      />
      <ChatSimulator companies={cfg.companies.filter((c) => !companyId || c.id === companyId).map((c) => ({ id: c.id, name: c.name }))} />
    </>
  );
}
