"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { convertDemoSalesEnquiry, loadDemoSalesEnquiries } from "@/lib/actions/demo-sales-actions";
import type { DemoEnquiry } from "@/lib/demo-sales";

export function DemoEnquiryActions({ enquiry }: { enquiry?: DemoEnquiry }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const dealPath = (id: string) => `/crm/sales-demo?deal=${id}`;

  if (enquiry?.deal_id) {
    return <Button variant="outline" asChild><Link href={dealPath(enquiry.deal_id)}>Open deal</Link></Button>;
  }

  return (
    <div>
      <Button type="button" disabled={pending} onClick={() => {
        setError("");
        start(async () => {
          if (enquiry) {
            const result = await convertDemoSalesEnquiry(enquiry.id);
            if (!result.ok) setError(result.error);
            else if (result.data) router.push(dealPath(result.data.dealId));
          } else {
            const result = await loadDemoSalesEnquiries();
            if (!result.ok) setError(result.error);
          }
        });
      }}>
        {enquiry ? pending ? "Converting…" : "Convert to deal" : pending ? "Loading…" : "Load sample enquiries"}
      </Button>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
    </div>
  );
}
