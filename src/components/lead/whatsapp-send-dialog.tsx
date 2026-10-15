"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { listWhatsAppTemplates, sendWhatsAppTemplate } from "@/lib/actions/whatsapp-actions";
import type { WhatsAppTemplate } from "@/lib/whatsapp/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

/** Approved-template picker + send, for companies whose WhatsApp is connected. Falls back to a wa.me link otherwise. */
export function WhatsAppSendDialog({ leadId, waNumber }: { leadId: string; waNumber: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [notConnected, setNotConnected] = useState(false);
  const [templates, setTemplates] = useState<WhatsAppTemplate[]>([]);
  const [templateName, setTemplateName] = useState("");
  const [vars, setVars] = useState<Record<string, string>>({});

  const selected = templates.find((t) => t.name === templateName);

  async function onOpenChange(v: boolean) {
    setOpen(v);
    if (!v || templates.length || notConnected) return;
    setLoading(true);
    const r = await listWhatsAppTemplates(leadId);
    setLoading(false);
    if (!r.ok) {
      setNotConnected(true);
      return;
    }
    setTemplates(r.data ?? []);
    setTemplateName(r.data?.[0]?.name ?? "");
  }

  async function send() {
    if (!templateName) return;
    setSending(true);
    const r = await sendWhatsAppTemplate({ leadId, template: templateName, variables: vars });
    setSending(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    toast.success("WhatsApp message sent");
    setOpen(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="inline-flex items-center gap-1.5 text-emerald-700 hover:bg-emerald-50"
        >
          <MessageCircle className="h-4 w-4" /> WhatsApp
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Send a WhatsApp message</DialogTitle>
          <DialogDescription>Only an approved template can open the chat.</DialogDescription>
        </DialogHeader>

        {loading && (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading templates…
          </div>
        )}

        {!loading && notConnected && (
          <div className="space-y-3 text-sm text-slate-600">
            <p>WhatsApp isn&apos;t connected for this company yet.</p>
            <a
              href={`https://wa.me/${waNumber}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-emerald-700 hover:bg-emerald-50"
            >
              <MessageCircle className="h-4 w-4" /> Open in WhatsApp instead
            </a>
          </div>
        )}

        {!loading && !notConnected && templates.length === 0 && (
          <p className="text-sm text-slate-500">No approved templates yet — approve one in the WhatsApp platform first.</p>
        )}

        {!loading && !notConnected && templates.length > 0 && (
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Template</label>
              <select
                className="w-full rounded-lg border bg-white px-2 py-1.5 text-sm"
                value={templateName}
                onChange={(e) => {
                  setTemplateName(e.target.value);
                  setVars({});
                }}
              >
                {templates.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </select>
              {selected && <p className="mt-1.5 text-xs text-slate-500">{selected.body_text}</p>}
            </div>
            {selected && selected.variables.body > 0 && (
              <div className="space-y-2">
                {Array.from({ length: selected.variables.body }, (_, i) => String(i + 1)).map((key) => (
                  <div key={key}>
                    <label className="mb-1 block text-xs font-medium text-slate-600">Variable {key}</label>
                    <input
                      className="w-full rounded-lg border px-2 py-1.5 text-sm"
                      value={vars[key] ?? ""}
                      onChange={(e) => setVars((v) => ({ ...v, [key]: e.target.value }))}
                    />
                  </div>
                ))}
              </div>
            )}
            <DialogFooter>
              <Button type="button" size="sm" disabled={sending || !templateName} onClick={send}>
                {sending && <Loader2 className="animate-spin" />} Send
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
