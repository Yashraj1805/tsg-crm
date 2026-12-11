import type { DemoEnquiry } from "@/lib/demo-sales";
import { formatDateTime } from "@/lib/utils";

export function DemoEnquiryProvenance({ enquiry }: { enquiry: DemoEnquiry }) {
  return (
    <dl className="grid grid-cols-1 gap-3 rounded-lg border bg-background p-3 text-sm sm:grid-cols-3">
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">Enquiry source</dt>
        <dd className="mt-1 break-words font-medium">{enquiry.source}</dd>
      </div>
      <div>
        <dt className="text-xs text-muted-foreground">Enquiry time (IST)</dt>
        <dd className="mt-1 font-medium">{enquiry.enquired_at
          ? <time dateTime={enquiry.enquired_at}>{formatDateTime(enquiry.enquired_at)}</time>
          : "Not provided"}</dd>
      </div>
      <div>
        <dt className="text-xs text-muted-foreground">Recorded in CRM (IST)</dt>
        <dd className="mt-1 font-medium"><time dateTime={enquiry.recorded_at}>{formatDateTime(enquiry.recorded_at)}</time></dd>
      </div>
    </dl>
  );
}
