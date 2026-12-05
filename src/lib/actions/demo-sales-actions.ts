"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { SALES_CURRENCIES } from "@/lib/demo-sales";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types/crm";

const uuid = z.string().uuid();
const name = z.string().trim().min(1, "Enter a name.").max(120);
const optionalText = z.string().trim().max(100).transform((value) => value || null);
const optionalId = z.union([uuid, z.literal("")]).transform((value) => value || null);
const stage = z.enum(["new", "qualified", "proposal", "won", "lost"]);
const id = uuid.optional();
const recordSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("account"), id, name, industry: optionalText }),
  z.object({
    kind: z.literal("contact"), id, name, account_id: optionalId, job_title: optionalText,
    email: z.union([z.string().trim().max(254).email(), z.literal("")]).transform((value) => value || null),
  }),
  z.object({
    kind: z.literal("deal"), id, title: name, account_id: uuid, contact_id: optionalId,
    stage, currency: z.enum(SALES_CURRENCIES),
    amount: z.string().regex(/^(?:\d{1,10}(?:\.\d{1,2})?)?$/, "Enter an amount with up to two decimal places.")
      .transform((value) => value === "" ? null : Number(value)),
    expected_close: z.union([z.string().date(), z.literal("")]).transform((value) => value || null),
  }),
]);

const path = "/crm/sales-demo";
const tables = { account: "demo_sales_accounts", contact: "demo_sales_contacts", deal: "demo_sales_deals" } as const;

async function currentWorkspace() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase.from("demo_sales_workspaces").select("id").eq("owner_id", user.id).maybeSingle();
  return { supabase, workspace: data?.id as string | undefined };
}

export async function openSalesDemo(): Promise<ActionResult> {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_demo_sales_workspace");
  if (error) return { ok: false, error: "Could not open the demo workspace. Try again." };
  revalidatePath(path);
  return { ok: true };
}

export async function saveDemoSalesRecord(input: unknown): Promise<ActionResult> {
  const { supabase, workspace } = await currentWorkspace();
  if (!workspace) return { ok: false, error: "Open your demo workspace first." };
  const parsed = recordSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the fields and try again." };
  const { kind, id: recordId, ...fields } = parsed.data;
  const table = supabase.from(tables[kind]);
  const query = recordId
    ? table.update(fields).eq("id", recordId).eq("workspace_id", workspace)
    : table.insert({ ...fields, workspace_id: workspace });
  const { data, error } = await query.select("id").maybeSingle();
  if (error?.code === "23503") {
    return { ok: false, error: kind === "contact" ? "Update the contact's linked deals before changing its account." : "Select a contact from the deal's account." };
  }
  if (error || !data) return { ok: false, error: "Could not save the record. Check the fields and try again." };
  revalidatePath(path);
  return { ok: true };
}

export async function moveDemoDeal(dealId: string, nextStage: string): Promise<ActionResult> {
  const { supabase, workspace } = await currentWorkspace();
  if (!workspace || !uuid.safeParse(dealId).success || !stage.safeParse(nextStage).success) {
    return { ok: false, error: "Choose a valid deal and stage." };
  }
  const { data, error } = await supabase.from("demo_sales_deals").update({ stage: nextStage })
    .eq("id", dealId).eq("workspace_id", workspace).select("id").maybeSingle();
  if (error || !data) return { ok: false, error: "Could not move the deal. Try again." };
  revalidatePath(path);
  return { ok: true };
}
