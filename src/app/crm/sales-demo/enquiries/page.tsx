import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Empty, PageHeader } from "@/components/crm/chips";
import { DemoEnquiryActions } from "@/components/crm/demo-enquiry-actions";
import { DemoEnquiryProvenance } from "@/components/crm/demo-enquiry-provenance";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { demoEnquiryColumns, type DemoEnquiry } from "@/lib/demo-sales";
import { createClient } from "@/lib/supabase/server";

export default async function DemoEnquiriesPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data: workspace, error } = await supabase.from("demo_sales_workspaces")
    .select("id").eq("owner_id", user.id).maybeSingle();

  const enquiries = workspace ? await supabase.from("demo_sales_enquiries")
    .select(demoEnquiryColumns).eq("workspace_id", workspace.id).order("title") : null;
  const rows = (enquiries?.data ?? []) as DemoEnquiry[];
  const contacts = workspace && rows.length
    ? await supabase.from("demo_sales_contacts").select("id,name,account_id").eq("workspace_id", workspace.id)
      .in("id", rows.map((row) => row.contact_id))
    : null;
  const accountIds = (contacts?.data ?? []).flatMap(({ account_id }) => account_id ? [account_id] : []);
  const accounts = workspace && accountIds.length
    ? await supabase.from("demo_sales_accounts").select("id,name").eq("workspace_id", workspace.id).in("id", accountIds)
    : null;
  const accountsById = new Map((accounts?.data ?? []).map(({ id, name }) => [id, name]));

  return (
    <>
      <PageHeader title="Qualified enquiries" description="Convert a fictional enquiry into a deal and keep its source and timing.">
        <Button asChild variant="outline"><Link href="/crm/sales-demo"><ArrowLeft aria-hidden /> Sales workspace</Link></Button>
      </PageHeader>
      {error || enquiries?.error || contacts?.error || accounts?.error ? (
        <Empty title="Could not load enquiries">Refresh the page to try again.</Empty>
      ) : !workspace ? (
        <Empty title="Open your Sales demo first"><Link href="/crm/sales-demo" className="text-primary hover:underline">Go to Sales demo</Link></Empty>
      ) : rows.length === 0 ? (
        <Empty title="No qualified enquiries yet">
          <p>Load one fictional business enquiry and one individual enquiry.</p>
          <div className="mt-4"><DemoEnquiryActions /></div>
        </Empty>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {rows.map((enquiry) => {
            const contact = contacts?.data?.find((item) => item.id === enquiry.contact_id);
            const account = contact?.account_id && accountsById.get(contact.account_id);
            return (
              <section key={enquiry.id} className="space-y-4 rounded-xl border bg-white p-4 sm:p-5">
                <div>
                  <h2 className="break-words font-semibold">{enquiry.title}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{contact?.name}{account ? ` · ${account}` : " · Individual"}</p>
                </div>
                <DemoEnquiryProvenance enquiry={enquiry} />
                <DemoEnquiryActions enquiry={enquiry} />
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
