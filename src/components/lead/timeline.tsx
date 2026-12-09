import { Bot, ChevronRight, Cog, MessageCircle, Phone, StickyNote, User } from "lucide-react";
import { ACTIVITY_LABELS, ACTOR_LABELS, PROVIDER_LABELS } from "@/lib/constants";
import type { ConfigIndex } from "@/lib/crm-data";
import type { Activity } from "@/lib/types/crm";
import { formatDateTime, relativeTime } from "@/lib/utils";

function ActorIcon({ a }: { a: Activity }) {
  if (a.actor_type === "human") return <User className="h-4 w-4" />;
  if (a.actor_type === "ai_caller" || a.actor_type === "ai_chatbot") return <Bot className="h-4 w-4" />;
  return <Cog className="h-4 w-4" />;
}

function KindIcon({ kind }: { kind: Activity["kind"] }) {
  if (kind === "call") return <Phone className="h-3.5 w-3.5" />;
  if (kind === "whatsapp") return <MessageCircle className="h-3.5 w-3.5" />;
  if (kind === "note") return <StickyNote className="h-3.5 w-3.5" />;
  return null;
}

/** Everything that happened to the lead, newest first, with who did it. */
export function Timeline({ activities, ix }: { activities: Activity[]; ix: ConfigIndex }) {
  return (
    <section aria-labelledby="lead-timeline-title" className="rounded-xl border bg-white p-4 sm:p-5">
      <h2 id="lead-timeline-title" className="mb-4 font-semibold">Timeline</h2>
      {activities.length === 0 && <p className="text-sm text-slate-500">No activity recorded yet.</p>}
      <ol className="divide-y">
        {activities.map((a) => {
          const isAi = a.actor_type === "ai_caller" || a.actor_type === "ai_chatbot";
          const fromCustomer = a.meta?.from === "customer";
          const who = fromCustomer
            ? "Customer"
            : a.actor_type === "human"
              ? (a.actor_id && ix.person.get(a.actor_id)?.full_name) || "A person"
              : isAi
                ? (a.ai_agent_id && ix.ai.get(a.ai_agent_id)?.name) ||
                  (a.provider ? PROVIDER_LABELS[a.provider] : ACTOR_LABELS[a.actor_type])
                : ACTOR_LABELS[a.actor_type];
          return (
            <li key={`${a.id}-${a.occurred_at}`} className="flex gap-3 py-3 first:pt-0 last:pb-0">
              <div
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                  isAi ? "bg-violet-100 text-violet-700" : a.actor_type === "human" ? "bg-slate-100 text-slate-700" : "bg-teal-50 text-teal-700"
                }`}
              >
                <ActorIcon a={a} />
              </div>
              <div className="min-w-0 flex-1 text-sm">
                <div className="flex flex-wrap items-center gap-x-2 text-slate-500">
                  <span className="font-medium text-slate-800">{who}</span>
                  <span className="inline-flex items-center gap-1">
                    <KindIcon kind={a.kind} />
                    {ACTIVITY_LABELS[a.kind] ?? a.kind}
                  </span>
                  {a.outcome && (
                    <span className="chip bg-slate-50 text-slate-700 ring-slate-200">{a.outcome.replace(/_/g, " ")}</span>
                  )}
                  {a.duration_sec ? <span>{Math.round(a.duration_sec / 6) / 10} min</span> : null}
                  <span title={formatDateTime(a.occurred_at)}>{relativeTime(a.occurred_at)}</span>
                </div>
                {a.summary && <p className="mt-1 break-words text-slate-700">{a.summary}</p>}
                {a.body && <p className="mt-1 whitespace-pre-wrap break-words text-slate-700">{a.body}</p>}
                {a.recording_url && (
                  <audio controls preload="none" src={a.recording_url} className="mt-2 h-8 w-full max-w-sm" />
                )}
                {a.transcript && (
                  <details className="mt-1">
                    <summary className="inline-flex cursor-pointer items-center gap-1 text-xs text-slate-500">
                      <ChevronRight className="h-3 w-3" /> Transcript
                    </summary>
                    <pre className="mt-1 whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-2 font-sans text-xs text-slate-600">
                      {a.transcript}
                    </pre>
                  </details>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
