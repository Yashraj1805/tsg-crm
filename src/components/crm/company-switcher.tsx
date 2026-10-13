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
    <label className="block text-xs text-slate-500">
      Company
      <select
        className="mt-1 block w-full rounded-lg border bg-white px-2 py-1.5 text-sm text-slate-900 disabled:opacity-60"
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
