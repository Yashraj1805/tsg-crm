"use client";

import { useEffect, useId, useState, useTransition, type FormEvent } from "react";
import { CheckCircle2, ClipboardList, StickyNote } from "lucide-react";
import { DemoEnquiryProvenance } from "@/components/crm/demo-enquiry-provenance";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { addDemoDealActivity, completeDemoFollowUp, listDemoDealActivity } from "@/lib/actions/demo-sales-actions";
import type { DemoDealActivity, DemoEnquiry } from "@/lib/demo-sales";
import { formatDate, formatDateTime } from "@/lib/utils";

export function DemoDealTimeline({ dealId, enquiry }: { dealId: string; enquiry?: DemoEnquiry }) {
  const [entries, setEntries] = useState<DemoDealActivity[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [kind, setKind] = useState<DemoDealActivity["kind"]>("note");
  const [attempt, setAttempt] = useState(0);
  const [pending, start] = useTransition();
  const formId = useId();
  const title = kind === "note" ? "Note" : "Follow-up task";

  useEffect(() => {
    let active = true;
    listDemoDealActivity(dealId).then((result) => {
      if (!active) return;
      if (result.ok && result.data) {
        setEntries(result.data.entries);
        setHasMore(result.data.hasMore);
      }
      else setLoadError(result.ok ? "Could not load the activity timeline." : result.error);
    }).catch(() => {
      if (active) setLoadError("Could not load the activity timeline.");
    });
    return () => { active = false; };
  }, [dealId, attempt]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    setError("");
    start(async () => {
      const result = await addDemoDealActivity(dealId, { ...fields, kind });
      if (!result.ok || !result.data) {
        setError(result.ok ? "Could not add the activity." : result.error);
        return;
      }
      const entry = result.data;
      setEntries((current) => [entry, ...(current ?? [])]);
      form.reset();
    });
  }

  function loadOlder() {
    const last = entries?.at(-1);
    if (!last) return;
    setError("");
    start(async () => {
      const result = await listDemoDealActivity(dealId, { created_at: last.created_at, id: last.id });
      if (!result.ok || !result.data) {
        setError(result.ok ? "Could not load older activity." : result.error);
        return;
      }
      const page = result.data;
      setEntries((current) => [...(current ?? []), ...page.entries]);
      setHasMore(page.hasMore);
    });
  }

  function complete(entryId: string) {
    setError("");
    start(async () => {
      const result = await completeDemoFollowUp(dealId, entryId);
      if (!result.ok || !result.data) {
        setError(result.ok ? "Could not complete the task." : result.error);
        return;
      }
      const updated = result.data;
      setEntries((current) => current?.map((entry) => entry.id === entryId ? updated : entry) ?? []);
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex gap-2" role="group" aria-label="Activity type">
        <Button type="button" size="sm" variant={kind === "note" ? "default" : "outline"} disabled={pending}
          aria-pressed={kind === "note"} onClick={() => setKind("note")}>Note</Button>
        <Button type="button" size="sm" variant={kind === "task" ? "default" : "outline"} disabled={pending}
          aria-pressed={kind === "task"} onClick={() => setKind("task")}>Follow-up task</Button>
      </div>
      <form key={kind} onSubmit={submit} className="grid gap-3 rounded-lg border bg-slate-50 p-3">
        <label className="grid gap-1.5 text-sm font-medium" htmlFor={`${formId}-body`}>{title}</label>
        {kind === "note"
          ? <Textarea id={`${formId}-body`} name="body" maxLength={2000} rows={3} required className="bg-white" />
          : <Input id={`${formId}-body`} name="body" maxLength={160} required className="bg-white" />}
        {kind === "task" && <div className="grid max-w-52 gap-1.5 text-sm font-medium">
          <label htmlFor={`${formId}-due`}>Due date</label>
          <Input id={`${formId}-due`} name="due_on" type="date" required className="bg-white" />
        </div>}
        <Button type="submit" size="sm" className="justify-self-start" disabled={pending || entries === null}>
          {kind === "note" ? "Add note" : "Add task"}
        </Button>
      </form>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <section aria-label="Activity timeline" aria-busy={entries === null && !loadError}>
        <h3 className="mb-2 text-sm font-semibold">Timeline</h3>
        {loadError && <div className="space-y-2">
          <p role="alert" className="text-sm text-destructive">{loadError}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => {
            setLoadError("");
            setAttempt((value) => value + 1);
          }}>Retry</Button>
        </div>}
        {entries === null && !loadError && <p role="status" className="text-sm text-slate-600">Loading activity…</p>}
        {entries?.length === 0 && <p className="text-sm text-slate-600">No notes or follow-up tasks yet.</p>}
        {entries && entries.length > 0 && <ol className="divide-y rounded-lg border">
          {entries.map((entry) => {
            const Icon = entry.kind === "note" ? StickyNote : entry.completed_at ? CheckCircle2 : ClipboardList;
            return (
              <li key={entry.id} className="flex items-start gap-3 p-3">
                <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-slate-600">
                    <span className="font-medium">{entry.kind === "note" ? "Note" : "Follow-up task"}</span>
                    <time dateTime={entry.created_at}>{formatDateTime(entry.created_at)}</time>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm">{entry.body}</p>
                  {entry.due_on && <p className="mt-1 text-xs text-slate-600">
                    Due <time dateTime={entry.due_on}>{formatDate(entry.due_on)}</time>
                    {entry.completed_at && <> · Completed <time dateTime={entry.completed_at}>{formatDateTime(entry.completed_at)}</time></>}
                  </p>}
                </div>
                {entry.kind === "task" && !entry.completed_at && <Button type="button" size="sm" variant="outline"
                  disabled={pending} aria-label={`Complete ${entry.body}`} onClick={() => complete(entry.id)}>Complete</Button>}
              </li>
            );
          })}
        </ol>}
        {enquiry?.converted_at && !hasMore && (
          <div className="mt-3 space-y-2 rounded-lg border p-3">
            <p className="text-sm font-medium">Converted from enquiry</p>
            <p className="text-xs text-muted-foreground"><time dateTime={enquiry.converted_at}>{formatDateTime(enquiry.converted_at)}</time></p>
            <DemoEnquiryProvenance enquiry={enquiry} />
          </div>
        )}
        {hasMore && <Button type="button" variant="outline" size="sm" disabled={pending} className="mt-3" onClick={loadOlder}>Load older activity</Button>}
      </section>
    </div>
  );
}
