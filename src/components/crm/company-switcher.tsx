"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { setActiveCompany } from "@/lib/actions/auth-actions";
import type { Company } from "@/lib/types/crm";

/** Group admin only: which company the screens show, or all three. */
export function CompanySwitcher({ companies, value }: { companies: Company[]; value: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <label className="block text-xs font-semibold text-muted-foreground">
      Company
      <select
        className="mt-1 block w-full h-10 rounded-lg border border-input bg-background px-2.5 text-sm font-medium text-foreground disabled:opacity-60"
        value={value ?? "all"}
        disabled={pending}
        onChange={(e) =>
          start(async () => {
            await setActiveCompany(e.target.value);
            router.refresh();
          })
        }
      >
        <option value="all">All companies</option>
        {companies.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}
