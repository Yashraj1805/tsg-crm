"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { Bot, Hand, Send, User } from "lucide-react";
import { toast } from "sonner";
import { chatbotMessage } from "@/lib/actions/ai-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Msg = { from: "customer" | "bot" | "system"; text: string };

const SUGGESTIONS = [
  "Hi",
  "Creta ka on road price kitna hai?",
  "Test drive chahiye",
  "Any discount?",
  "EMI kitni banegi?",
  "I want to exchange my old car",
  "Car service book karni hai",
  "Talk to a person",
  "Stop messaging me",
];

const randomPhone = () => `9${Math.random() < 0.5 ? 8 : 9}${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

export function ChatSimulator({ companies }: { companies: { id: string; name: string }[] }) {
  const [pending, start] = useTransition();
  const [companyId, setCompanyId] = useState(companies[0]?.id ?? "");
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("Rahul Sharma");
  const [text, setText] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [lead, setLead] = useState<{ id: string; no: string; stage: string | null; handoff: boolean } | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => setPhone(randomPhone()), []);
  useEffect(() => end.current?.scrollIntoView({ behavior: "smooth" }), [msgs]);

  function reset() {
    setMsgs([]);
    setLead(null);
    setPhone(randomPhone());
  }

  function send(message: string) {
    const m = message.trim();
    if (!m || !companyId) return;
    setMsgs((x) => [...x, { from: "customer", text: m }]);
    setText("");
    start(async () => {
      const r = await chatbotMessage({ companyId, phone, name, message: m, leadId: lead?.id });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      const d = r.data!;
      const notes: Msg[] = [{ from: "bot", text: d.reply }];
      if (!lead) notes.push({ from: "system", text: `Lead ${d.leadNo} opened (source: Website Chatbot)` });
      if (d.code) notes.push({ from: "system", text: `Outcome “${d.code.replace(/_/g, " ")}”${d.stage ? ` → stage ${d.stage}` : ""}` });
      if (d.handoff) notes.push({ from: "system", text: "Handed to a person — it's now in their “Needs a person” queue." });
      setMsgs((x) => [...x, ...notes]);
      setLead({ id: d.leadId, no: d.leadNo, stage: d.stage ?? lead?.stage ?? null, handoff: d.handoff || Boolean(lead?.handoff) });
    });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="flex h-[70vh] flex-col overflow-hidden rounded-xl border bg-white">
        <div className="flex flex-wrap items-center gap-2 border-b bg-emerald-700 px-4 py-3 text-white">
          <Bot className="h-5 w-5" />
          <span className="font-medium">{companies.find((c) => c.id === companyId)?.name ?? "TSG"} · Assistant</span>
          <span className="ml-auto text-xs text-emerald-100">Demo — no real message is sent</span>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto bg-[#efeae2] p-4">
          {msgs.length === 0 && <p className="text-center text-sm text-slate-500">Send a message as the customer, or pick one below.</p>}
          {msgs.map((m, i) =>
            m.from === "system" ? (
              <div key={i} className="text-center">
                <span className="rounded-full bg-white/80 px-3 py-1 text-xs text-slate-600 shadow-sm">{m.text}</span>
              </div>
            ) : (
              <div key={i} className={`flex ${m.from === "customer" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[80%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm shadow-sm ${
                    m.from === "customer" ? "bg-[#d9fdd3]" : "bg-white"
                  }`}
                >
                  {m.text}
                </div>
              </div>
            )
          )}
          {pending && <div className="text-xs text-slate-500">Assistant is typing…</div>}
          <div ref={end} />
        </div>
        <div className="flex flex-wrap gap-1.5 border-t px-3 py-2">
          {SUGGESTIONS.map((sg) => (
            <button
              key={sg}
              type="button"
              disabled={pending}
              onClick={() => send(sg)}
              className="chip cursor-pointer bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"
            >
              {sg}
            </button>
          ))}
        </div>
        <form
          className="flex gap-2 border-t p-3"
          onSubmit={(e) => {
            e.preventDefault();
            send(text);
          }}
        >
          <Input placeholder="Type a message" value={text} onChange={(e) => setText(e.target.value)} disabled={pending} />
          <Button type="submit" disabled={pending || !text.trim()} aria-label="Send">
            <Send />
          </Button>
        </form>
      </div>

      <div className="space-y-4">
        <div className="space-y-3 rounded-xl border bg-white p-4 text-sm">
          <h2 className="font-semibold">The customer</h2>
          {companies.length > 1 && (
            <select className="w-full rounded-lg border bg-white px-2 py-1.5" value={companyId} onChange={(e) => (setCompanyId(e.target.value), reset())}>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          <label className="block space-y-1">
            <span className="text-xs text-slate-500">Name</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} disabled={Boolean(lead)} />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-slate-500">Phone (fake demo number)</span>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} disabled={Boolean(lead)} />
          </label>
          <Button variant="outline" size="sm" onClick={reset}>
            <User /> New customer
          </Button>
        </div>

        {lead && (
          <div className="space-y-2 rounded-xl border bg-white p-4 text-sm">
            <h2 className="font-semibold">In the CRM</h2>
            <div>
              Lead{" "}
              <Link href={`/crm/leads/${lead.id}`} className="font-medium text-primary hover:underline">
                {lead.no}
              </Link>
            </div>
            {lead.stage && <div>Stage: {lead.stage}</div>}
            {lead.handoff && (
              <div className="flex items-center gap-1.5 text-amber-700">
                <Hand className="h-4 w-4" /> Waiting for a person
              </div>
            )}
            <Link href={`/crm/leads/${lead.id}`} className="inline-block text-xs text-primary hover:underline">
              Open the lead and its timeline →
            </Link>
          </div>
        )}

        <div className="rounded-xl border bg-white p-4 text-xs text-slate-500">
          Answers come only from <Link href="/crm/settings/knowledge" className="text-primary hover:underline">the knowledge base</Link>. The bot
          never offers discounts or delivery dates and passes complaints to a person.
        </div>
      </div>
    </div>
  );
}
