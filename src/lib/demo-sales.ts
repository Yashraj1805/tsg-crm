export const SALES_STAGES = [
  { id: "new", label: "New", dot: "bg-slate-400" },
  { id: "qualified", label: "Qualified", dot: "bg-sky-500" },
  { id: "proposal", label: "Proposal", dot: "bg-amber-500" },
  { id: "won", label: "Won", dot: "bg-emerald-500" },
  { id: "lost", label: "Lost", dot: "bg-rose-400" },
] as const;

export const SALES_CURRENCIES = ["INR", "USD", "EUR", "GBP"] as const;
export type SalesStage = (typeof SALES_STAGES)[number]["id"];
export type SalesCurrency = (typeof SALES_CURRENCIES)[number];

export type DemoAccount = { id: string; name: string; industry: string | null };
export type DemoContact = { id: string; name: string; email: string | null; job_title: string | null; account_id: string | null };
export type DemoDeal = {
  id: string;
  title: string;
  account_id: string;
  contact_id: string | null;
  stage: SalesStage;
  amount: number | null;
  currency: SalesCurrency;
  expected_close: string | null;
};
