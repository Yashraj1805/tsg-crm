"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { sendWhatsAppText } from "@/lib/actions/whatsapp-actions";
import type { Activity } from "@/lib/types/crm";
import { cn, formatDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";

function time(iso: string) {
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

/** The lead's WhatsApp messages, as a chat thread — not the full activity timeline. */
export function WhatsAppChat({
  leadId,
  messages,
  connected,
  withinSession,
}: {
  leadId: string;
  messages: Activity[];
  connected: boolean;
  withinSession: boolean;
}) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [sending, start] = useTransition();
  const bottomRef = useRef<HTMLDivElement>(null);

  function send() {
    const text = body.trim();
    if (!text) return;
    start(async () => {
      const r = await sendWhatsAppText({ leadId, body: text });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      setBody("");
      router.refresh();
      requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }));
    });
  }

  if (!connected && messages.length === 0) return null;

  return (
    <div className="flex flex-col rounded-xl border bg-white">
      <div className="border-b px-4 py-3">
        <h2 className="text-sm font-semibold">WhatsApp</h2>
      </div>

      <div className="flex max-h-[480px] min-h-[160px] flex-col gap-2 overflow-y-auto bg-[#e9edf1] p-4">
        {messages.length === 0 && <p className="m-auto text-sm text-slate-500">No messages yet.</p>}
        {messages.map((m) => {
          const out = m.direction === "outbound";
          return (
            <div key={`${m.id}-${m.occurred_at}`} className={cn("flex", out ? "justify-end" : "justify-start")}>
              <div
                className={cn(
                  "max-w-[75%] rounded-lg px-3 py-1.5 text-sm shadow-sm",
                  out ? "rounded-tr-none bg-[#d9fdd3] text-slate-900" : "rounded-tl-none bg-white text-slate-900"
                )}
                title={formatDateTime(m.occurred_at)}
              >
                <p className="whitespace-pre-wrap">{m.body}</p>
                <p className="mt-0.5 text-right text-[10px] text-slate-400">{time(m.occurred_at)}</p>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <div className="border-t p-3">
        {connected ? (
          withinSession ? (
            <div className="flex items-end gap-2">
              <textarea
                className="min-h-9 flex-1 resize-none rounded-lg border px-3 py-2 text-sm"
                rows={1}
                placeholder="Type a message…"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                disabled={sending}
              />
              <Button size="sm" onClick={send} disabled={sending || !body.trim()}>
                {sending ? <Loader2 className="animate-spin" /> : <Send />}
              </Button>
            </div>
          ) : (
            <p className="text-center text-xs text-slate-500">
              The 24-hour window is closed — use the WhatsApp button above to send a template and reopen it.
            </p>
          )
        ) : (
          <p className="text-center text-xs text-slate-500">WhatsApp isn&apos;t connected for this company yet.</p>
        )}
      </div>
    </div>
  );
}
