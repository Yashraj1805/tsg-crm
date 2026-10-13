"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { IMPORT_FIELDS, type ImportField } from "@/lib/import-map";
import { isAdminRole } from "@/lib/roles";
import type { ActionResult, AppRole } from "@/lib/types/crm";

/** Who may bulk-import leads. Mirrored by the /crm/import page. */
const IMPORT_ROLES: AppRole[] = ["sales_manager", "marketing", "team_lead"];

function canImport(role: AppRole): boolean {
  return isAdminRole(role) || IMPORT_ROLES.includes(role);
}

const uuid = z.string().uuid();
const cell = z.union([z.string().max(1000), z.number().finite()]);

// Only what a spreadsheet row can carry: the mapped fields plus the company,
// pipeline and default source chosen on the screen. Anything else a crafted
// request adds (owner_id, temperature, created_via...) is rejected, so the
// import cannot do more than the form offers.
const fieldShape = Object.fromEntries(
  (Object.keys(IMPORT_FIELDS) as ImportField[]).map((f) => [f, cell.optional()])
) as Record<ImportField, z.ZodOptional<typeof cell>>;

const rowSchema = z
  .object({
    company_id: uuid,
    pipeline_id: uuid,
    source_id: uuid.optional(),
    _row: z.number().int().positive(),
    ...fieldShape,
  })
  .strict();

const rowsSchema = z.array(rowSchema).min(1, "No rows to import.").max(2000, "Send at most 2,000 rows at a time.");

export type ImportRow = z.input<typeof rowSchema>;
export type ImportChunkResult = { created: number; duplicates: number; errors: { row: number; error: string }[] };

export async function importLeadsChunk(rows: unknown): Promise<ActionResult<ImportChunkResult>> {
  try {
    const s = await requireUser();
    if (!canImport(s.profile.role)) return { ok: false, error: "You are not allowed to import leads." };

    const parsed = rowsSchema.safeParse(rows);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const at = typeof issue?.path[0] === "number" ? ` (row ${issue.path[0] + 1} of this batch)` : "";
      return { ok: false, error: (issue?.message ?? "Check the rows.") + at };
    }

    if (s.profile.role !== "group_admin") {
      const own = s.profile.company_id;
      if (!own || parsed.data.some((r) => r.company_id !== own)) {
        return { ok: false, error: "You can only import leads into your own company." };
      }
    }

    // The person's own client: create_or_merge_lead re-checks the company
    // and every RLS rule applies, exactly as for a lead typed in by hand.
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("import_leads", { p_rows: parsed.data });
    if (error) return { ok: false, error: error.message };

    const res = (data ?? {}) as Partial<ImportChunkResult>;
    revalidatePath("/crm", "layout");
    return {
      ok: true,
      data: {
        created: Number(res.created ?? 0),
        duplicates: Number(res.duplicates ?? 0),
        errors: Array.isArray(res.errors)
          ? res.errors.map((e) => ({ row: Number(e.row), error: String(e.error) }))
          : [],
      },
    };
  } catch (e) {
    unstable_rethrow(e); // requireUser's redirect to /login is a throw; let it through.
    return { ok: false, error: e instanceof Error ? e.message : "Import failed." };
  }
}
