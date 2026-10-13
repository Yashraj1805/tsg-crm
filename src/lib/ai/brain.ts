/**
 * The AI "brain": what the chatbot replies, what result an AI call had,
 * what a person should do next, which AI calls look wrong.
 *
 * This is the DEMO brain -- keyword rules and the company's knowledge base,
 * no model behind it -- so the whole automated flow can be shown before any
 * AI account is connected. The real one (an LLM such as Claude for chat,
 * Rootle / Qcall for voice) implements the same functions; the screens,
 * outcome codes and database don't change.
 *
 * No server imports, so it can be unit-tested and used anywhere.
 */
import type { Lead, PipelineKind } from "@/lib/types/crm";

export type Knowledge = {
  kind: string;
  title: string;
  body: string;
  model: string | null;
  data: Record<string, unknown>;
};

export type BrainReply = {
  reply: string;
  /** Outcome code for apply_call_outcome, when the turn changes the lead. */
  code?: string;
  /** One line for the lead's timeline and AI summary. */
  summary?: string;
  extracted?: Record<string, unknown>;
  /** Pipeline to open a new lead in, when this is the first message. */
  pipeline: PipelineKind;
};

const inr = (n: unknown) =>
  typeof n === "number" && Number.isFinite(n)
    ? new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n)
    : null;

const has = (text: string, words: string[]) => words.some((w) => new RegExp(`(^|[^a-z])${w}([^a-z]|$)`, "i").test(text));

// English and the Hinglish customers actually type.
const INTENTS: { intent: string; words: string[] }[] = [
  { intent: "stop", words: ["stop", "unsubscribe", "dnd", "do not call", "dont call", "don't call", "mat karo"] },
  { intent: "complaint", words: ["complaint", "worst", "bad service", "problem", "issue", "pareshan", "shikayat"] },
  { intent: "human", words: ["agent", "human", "person", "executive", "call me", "baat", "talk to", "manager"] },
  { intent: "not_interested", words: ["not interested", "no thanks", "already bought", "bought", "nahi chahiye", "cancel"] },
  { intent: "test_drive", words: ["test drive", "testdrive", "td", "drive"] },
  { intent: "discount", words: ["discount", "best price", "deal", "kam", "negotiate", "cash discount"] },
  { intent: "finance", words: ["emi", "loan", "finance", "down payment", "downpayment", "kist"] },
  { intent: "exchange", words: ["exchange", "old car", "purani", "trade in", "sell my car"] },
  { intent: "insurance", words: ["insurance", "policy", "renew", "renewal", "bima"] },
  { intent: "service", words: ["service", "servicing", "repair", "pms", "oil change", "brake", "ac service", "dent", "paint", "accident"] },
  { intent: "price", words: ["price", "kitna", "kitne", "rate", "cost", "on road", "onroad", "daam", "kimat", "quotation", "offer", "offers"] },
  { intent: "greeting", words: ["hi", "hello", "hey", "namaste", "hii", "good morning", "good evening"] },
];

export function detectIntent(message: string): string {
  const m = message.toLowerCase();
  return INTENTS.find((i) => has(m, i.words))?.intent ?? "unknown";
}

export function detectModel(message: string, models: string[]): string | null {
  const m = message.toLowerCase();
  // Longest name first: "Creta N Line" before "Creta", "Innova Hycross" before "Innova".
  return [...models].sort((a, b) => b.length - a.length).find((x) => m.includes(x.toLowerCase())) ?? null;
}

function priceLine(model: string | null, kb: Knowledge[]): string | null {
  const item = kb.find((k) => k.kind === "price" && model && k.model?.toLowerCase() === model.toLowerCase());
  if (!item) return null;
  const onRoad = inr(item.data.on_road);
  const ex = inr(item.data.ex_showroom);
  const parts = [ex && `ex-showroom from ${ex}`, onRoad && `on-road about ${onRoad}`].filter(Boolean);
  return `${item.title}: ${parts.join(", ") || item.body}`;
}

const firstOf = (kb: Knowledge[], kind: string) => kb.filter((k) => k.kind === kind).slice(0, 2);

/**
 * The chatbot's answer to one customer message. Guardrails are built in:
 * it quotes only what the knowledge base says, never offers a discount, and
 * hands over complaints and anyone who asks for a person.
 */
export function chatbotReply(
  message: string,
  ctx: { company: string; models: string[]; knowledge: Knowledge[]; currentModel: string | null; isWorkshop: boolean }
): BrainReply {
  const intent = detectIntent(message);
  const model = detectModel(message, ctx.models) ?? ctx.currentModel;
  const salesPipeline: PipelineKind = ctx.isWorkshop ? "service" : "new_car";
  const extracted: Record<string, unknown> = model ? { model_name: model } : {};
  const ask = ctx.models.length ? ` Which model are you looking at — ${ctx.models.slice(0, 4).join(", ")}…?` : "";

  switch (intent) {
    case "stop":
      return {
        reply: "Understood. We won't call or message you again. Reply START any time if you change your mind.",
        code: "do_not_call",
        summary: "Customer asked not to be contacted.",
        pipeline: salesPipeline,
      };
    case "complaint":
      return {
        reply: "I'm sorry about that. I've passed this to our customer care manager, who will call you shortly.",
        code: "complaint",
        summary: `Complaint: "${message.slice(0, 140)}"`,
        pipeline: ctx.isWorkshop ? "service" : salesPipeline,
      };
    case "human":
      return {
        reply: "Sure — connecting you with our team. Someone will call you within 15 minutes.",
        code: "wants_human",
        summary: "Customer asked to speak to a person.",
        extracted,
        pipeline: salesPipeline,
      };
    case "not_interested":
      return {
        reply: "No problem, thank you for letting us know. If you need anything later, just message here.",
        code: "not_interested",
        summary: "Customer said they are not interested.",
        pipeline: salesPipeline,
      };
    case "test_drive":
      return model
        ? {
            reply: `Great choice! I've requested a test drive of the ${model}. Our consultant will call you to fix a time — at the showroom or at your home.`,
            code: "test_drive_booked",
            summary: `Asked for a test drive of the ${model}; handed to a consultant to fix the slot.`,
            extracted: { ...extracted, test_drive_requested: true },
            pipeline: "new_car",
          }
        : { reply: `Happy to arrange a test drive.${ask}`, pipeline: "new_car" };
    case "discount": {
      const offers = firstOf(ctx.knowledge, "offer").map((o) => `• ${o.title}: ${o.body}`).join("\n");
      return {
        reply: `${offers ? `Current offers:\n${offers}\n\n` : ""}For your best price, our sales consultant will call you with a personal quote.`,
        code: "hot_lead",
        summary: `Asked for a discount${model ? ` on the ${model}` : ""}; consultant to share a quote.`,
        extracted,
        pipeline: "new_car",
      };
    }
    case "finance": {
      const f = firstOf(ctx.knowledge, "finance").map((o) => `• ${o.title}: ${o.body}`).join("\n");
      return {
        reply: `${f || "We work with leading banks for car loans."}\n\nShall I ask our finance team to share an EMI plan${model ? ` for the ${model}` : ""}?`,
        code: "details_shared",
        summary: `Asked about finance${model ? ` for the ${model}` : ""}; shared schemes.`,
        extracted: { ...extracted, finance_required: true },
        pipeline: "new_car",
      };
    }
    case "exchange":
      return {
        reply: "We can evaluate your current car and adjust its value in the new one. What's the make, model and year of your car?",
        code: "interested",
        summary: "Wants to exchange their current car.",
        extracted: { ...extracted, exchange_required: true },
        pipeline: "used_car",
      };
    case "insurance": {
      const i = firstOf(ctx.knowledge, "insurance").map((o) => `• ${o.title}: ${o.body}`).join("\n");
      return {
        reply: `${i || "We can renew your car insurance with leading insurers."}\n\nPlease share your car's registration number and I'll get you a quote.`,
        code: "details_shared",
        summary: "Asked about insurance renewal.",
        pipeline: "insurance",
      };
    }
    case "service": {
      const s = firstOf(ctx.knowledge, "service").map((o) => `• ${o.title}: ${o.body}`).join("\n");
      return {
        reply: `${s ? `${s}\n\n` : ""}I've booked a service appointment request. Our service advisor will confirm the slot — would you like free pickup & drop?`,
        code: "appointment_booked",
        summary: "Asked for a service booking; appointment requested.",
        extracted,
        pipeline: "service",
      };
    }
    case "price": {
      const line = priceLine(model, ctx.knowledge);
      if (!model) return { reply: `I can share prices and current offers.${ask}`, pipeline: salesPipeline };
      return {
        reply: line
          ? `${line}.\n\nPrices vary by variant and city. Would you like a test drive, or a detailed quote on WhatsApp?`
          : `Our consultant will share the latest ${model} price list with you shortly. Would you like a test drive as well?`,
        code: "details_shared",
        summary: `Asked for the ${model} price; ${line ? "shared it" : "consultant to share it"}.`,
        extracted,
        pipeline: "new_car",
      };
    }
    case "greeting":
      return {
        reply: ctx.isWorkshop
          ? `Namaste! Welcome to ${ctx.company}. I can book a service, repair or insurance claim for any car. What do you need help with?`
          : `Namaste! Welcome to ${ctx.company}. I can help with prices, offers, test drives, finance, exchange and service.${ask}`,
        pipeline: salesPipeline,
      };
    default:
      return {
        reply: "I can help with prices, offers, test drives, finance, exchange, service and insurance. Or type “agent” to talk to a person.",
        pipeline: salesPipeline,
      };
  }
}

/** What a person should do next with this lead, in one line. */
export function nextBestAction(
  l: Pick<Lead, "stage_category" | "needs_human" | "handoff_reason" | "handoff_at" | "handler" | "next_followup_at" | "attempts" | "finance_required" | "exchange_required" | "test_drive_requested" | "temperature">,
  stageName: string | null,
  slaMinutes = 15,
  now = Date.now()
): { text: string; urgent: boolean } | null {
  if (l.stage_category !== "open") return null;
  if (l.needs_human) {
    const waited = l.handoff_at ? Math.round((now - new Date(l.handoff_at).getTime()) / 60000) : 0;
    return {
      text: `Call now: ${l.handoff_reason ?? "handed over by the AI"}${waited > slaMinutes ? ` — waiting ${waited} min, over the ${slaMinutes}-min target` : ""}`,
      urgent: true,
    };
  }
  if (l.handler !== "human") return { text: "The AI is handling this lead; it will hand over when a person is needed.", urgent: false };
  if (stageName === "Test Drive") return { text: "Confirm the test-drive slot and send the location on WhatsApp.", urgent: true };
  if (stageName === "Appointment") return { text: "Confirm the visit a day before and share the showroom location.", urgent: false };
  if (l.attempts >= 2) return { text: "Calls aren't connecting — try WhatsApp, or a different time of day.", urgent: false };
  if (l.temperature === "hot" && !l.test_drive_requested) return { text: "Hot lead: offer a home test drive.", urgent: true };
  if (l.finance_required) return { text: "Share EMI options from two banks.", urgent: false };
  if (l.exchange_required) return { text: "Book an evaluation of their current car.", urgent: false };
  return { text: "Call and qualify: model, budget, timeline, exchange, finance.", urgent: false };
}

export type QaFlag = "too_short" | "no_summary" | "complaint" | "handoff_unanswered";

const UNREACHABLE = new Set(["no_answer", "busy", "switched_off", "call_disconnected"]);

/** Simple checks on one AI call, to pick out the ones a person should listen to. */
export function qaFlags(a: { outcome: string | null; duration_sec: number | null; summary: string | null }): QaFlag[] {
  const flags: QaFlag[] = [];
  const connected = a.outcome && !UNREACHABLE.has(a.outcome);
  if (connected && (a.duration_sec ?? 0) > 0 && (a.duration_sec ?? 0) < 20) flags.push("too_short");
  if (connected && !a.summary) flags.push("no_summary");
  if (a.outcome === "complaint") flags.push("complaint");
  return flags;
}

/** Plausible call results by pipeline, for the demo autopilot. */
export const DEMO_OUTCOMES: Record<string, [string, number][]> = {
  default: [
    ["no_answer", 26], ["busy", 9], ["switched_off", 5], ["callback_requested", 8], ["interested", 10],
    ["details_shared", 10], ["future_requirement", 5], ["hot_lead", 5], ["appointment_booked", 6],
    ["test_drive_booked", 4], ["wants_human", 2], ["not_interested", 6], ["wrong_number", 4],
  ],
  service: [
    ["no_answer", 25], ["busy", 8], ["callback_requested", 12], ["appointment_booked", 25],
    ["serviced_elsewhere", 10], ["vehicle_sold", 4], ["future_requirement", 8], ["complaint", 2], ["wrong_number", 3],
  ],
  insurance: [
    ["no_answer", 25], ["busy", 8], ["callback_requested", 12], ["details_shared", 25],
    ["hot_lead", 8], ["renewed_elsewhere", 12], ["vehicle_sold", 3], ["wrong_number", 3],
  ],
};

export function pickWeighted<T>(pairs: [T, number][], r = Math.random()): T {
  const total = pairs.reduce((n, [, w]) => n + w, 0);
  let x = r * total;
  for (const [v, w] of pairs) if ((x -= w) <= 0) return v;
  return pairs[0][0];
}

/** "HH:MM" in IST is inside [start, end). */
export function inCallingWindow(start: string, end: string, now = new Date()): boolean {
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
  return hm >= start.slice(0, 5) && hm < end.slice(0, 5);
}
