export const SALES_STAGES = [
  { id: "new", label: "New", dot: "bg-slate-400" },
  { id: "qualified", label: "Qualified", dot: "bg-sky-500" },
  { id: "proposal", label: "Proposal", dot: "bg-amber-500" },
  { id: "won", label: "Won", dot: "bg-emerald-500" },
  { id: "lost", label: "Lost", dot: "bg-rose-400" },
] as const;

export const SALES_CURRENCIES = ["INR", "USD", "EUR", "GBP"] as const;
export const DEMO_SALES_OWNERS = {
  alex: "Alex Morgan",
  sam: "Sam Rivera",
  taylor: "Taylor Chen",
} as const;
export type DemoSalesOwner = keyof typeof DEMO_SALES_OWNERS;
export type SalesStage = (typeof SALES_STAGES)[number]["id"];
export type SalesCurrency = (typeof SALES_CURRENCIES)[number];

export type DemoAccount = { id: string; name: string; industry: string | null };
export type DemoContact = { id: string; name: string; email: string | null; job_title: string | null; account_id: string | null };
export type DemoDeal = {
  id: string;
  title: string;
  account_id: string | null;
  contact_id: string | null;
  stage: SalesStage;
  amount: number | null;
  currency: SalesCurrency;
  expected_close: string | null;
  owner_key: DemoSalesOwner | null;
};

export type DemoEnquiry = {
  id: string;
  title: string;
  contact_id: string;
  source: string;
  enquired_at: string | null;
  recorded_at: string;
  deal_id: string | null;
  converted_at: string | null;
};

export const demoEnquiryColumns = "id,title,contact_id,source,enquired_at,recorded_at,deal_id,converted_at";

export type DemoDealActivity = {
  id: string;
  kind: "task" | "note";
  body: string;
  due_on: string | null;
  created_at: string;
  completed_at: string | null;
};

export type DemoSalesDashboard = {
  stage_values: { stage: SalesStage; currency: SalesCurrency; deal_count: number; total_amount: number | null }[];
  overdue_count: number;
  overdue_tasks: { id: string; deal_id: string; body: string; due_on: string; deal_title: string }[];
};
