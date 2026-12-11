import { Empty } from "@/components/crm/chips";
import { OpenSalesDemo, SalesDemo } from "@/components/crm/sales-demo";
import { requireUser } from "@/lib/auth";
import { demoEnquiryColumns, type DemoAccount, type DemoContact, type DemoDeal, type DemoEnquiry } from "@/lib/demo-sales";
import { createClient } from "@/lib/supabase/server";

export default async function SalesDemoPage({ searchParams }: {
  searchParams: Promise<{ deal?: string | string[] }>;
}) {
  const user = await requireUser();
  const supabase = await createClient();
  const { data: workspace, error } = await supabase.from("demo_sales_workspaces")
    .select("id").eq("owner_id", user.id).maybeSingle();
  if (error) return <Empty title="Sales demo is unavailable">Try again later.</Empty>;
  if (!workspace) return <OpenSalesDemo />;

  const [accounts, contacts, deals, enquiries] = await Promise.all([
    supabase.from("demo_sales_accounts").select("id,name,industry").eq("workspace_id", workspace.id).order("name"),
    supabase.from("demo_sales_contacts").select("id,name,email,job_title,account_id").eq("workspace_id", workspace.id).order("name"),
    supabase.from("demo_sales_deals").select("id,title,account_id,contact_id,stage,amount,currency,expected_close,owner_key")
      .eq("workspace_id", workspace.id).order("title"),
    supabase.from("demo_sales_enquiries").select(demoEnquiryColumns).eq("workspace_id", workspace.id).not("deal_id", "is", null),
  ]);
  if (accounts.error || contacts.error || deals.error || enquiries.error) {
    return <Empty title="Could not load the Sales demo">Refresh the page to try again.</Empty>;
  }
  const { deal } = await searchParams;
  const demoDeals = deals.data as DemoDeal[];
  const activityDeal = demoDeals.find((item) => item.id === deal);
  return <SalesDemo key={activityDeal?.id ?? "pipeline"} accounts={accounts.data as DemoAccount[]}
    contacts={contacts.data as DemoContact[]} deals={demoDeals} activityDeal={activityDeal} enquiries={enquiries.data as DemoEnquiry[]} />;
}
