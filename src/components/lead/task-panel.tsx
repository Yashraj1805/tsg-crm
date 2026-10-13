"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { addTask, completeTask } from "@/lib/actions/lead-actions";
import type { Task } from "@/lib/types/crm";
import { formatDateTime, relativeTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function TaskPanel({ leadId, tasks, people }: { leadId: string; tasks: Task[]; people: Record<string, string> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const open = tasks.filter((t) => t.status === "open");

  function add() {
    if (!title.trim() || !due) {
      toast.error("Title and time, please");
      return;
    }
    start(async () => {
      const r = await addTask({ leadId, title, kind: "call", dueAt: new Date(due).toISOString() });
      if (!r.ok) toast.error(r.error);
      else {
        setTitle("");
        setDue("");
        router.refresh();
      }
    });
  }

  return (
    <div className="rounded-xl border bg-white p-4">
      <h2 className="mb-3 text-sm font-semibold">Tasks</h2>
      {open.length === 0 && <p className="mb-3 text-sm text-slate-500">No open tasks.</p>}
      <ul className="mb-3 space-y-2">
        {open.map((t) => {
          const overdue = new Date(t.due_at) < new Date();
          return (
            <li key={t.id} className="flex items-start justify-between gap-2 text-sm">
              <div>
                <div className="font-medium">{t.title}</div>
                <div className={`text-xs ${overdue ? "text-red-600" : "text-slate-500"}`} title={formatDateTime(t.due_at)}>
                  {relativeTime(t.due_at)}
                  {t.assignee_id && people[t.assignee_id] ? ` · ${people[t.assignee_id]}` : ""}
                  {t.created_via !== "human" ? ` · by ${t.created_via}` : ""}
                </div>
              </div>
              <Button
                size="icon"
                variant="outline"
                className="h-7 w-7"
                disabled={pending}
                aria-label="Mark done"
                onClick={() =>
                  start(async () => {
                    const r = await completeTask(t.id);
                    if (!r.ok) toast.error(r.error);
                    else router.refresh();
                  })
                }
              >
                <Check className="h-3.5 w-3.5" />
              </Button>
            </li>
          );
        })}
      </ul>
      <div className="space-y-2">
        <Input placeholder="New task, e.g. Share EMI options" value={title} onChange={(e) => setTitle(e.target.value)} />
        <div className="flex gap-2">
          <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} className="flex-1 rounded-lg border px-2 py-1 text-sm" />
          <Button size="sm" variant="outline" onClick={add} disabled={pending}>
            Add
          </Button>
        </div>
      </div>
    </div>
  );
}
