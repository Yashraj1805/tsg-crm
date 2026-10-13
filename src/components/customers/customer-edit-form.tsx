"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updateCustomer } from "@/lib/actions/lead-actions";

export function CustomerEditForm({
  customer,
}: {
  customer: { id: string; full_name: string | null; email: string | null; city: string | null; dnd: boolean };
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState(customer.full_name ?? "");
  const [email, setEmail] = useState(customer.email ?? "");
  const [city, setCity] = useState(customer.city ?? "");
  const [dnd, setDnd] = useState(customer.dnd);

  const dirty =
    name !== (customer.full_name ?? "") ||
    email !== (customer.email ?? "") ||
    city !== (customer.city ?? "") ||
    dnd !== customer.dnd;

  function save(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await updateCustomer(customer.id, { full_name: name, email, city, dnd });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Customer updated.");
      router.refresh();
    });
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="c-name">Name</Label>
        <Input id="c-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="c-email">Email</Label>
        <Input id="c-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="c-city">City</Label>
        <Input id="c-city" value={city} onChange={(e) => setCity(e.target.value)} maxLength={80} />
      </div>
      <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-rose-600"
          checked={dnd}
          onChange={(e) => setDnd(e.target.checked)}
        />
        <span className="text-sm">
          <span className="font-medium">Do not disturb</span>
          <span className="block text-xs text-slate-500">No calls or messages, from people or AI agents.</span>
        </span>
      </label>
      <Button type="submit" size="sm" disabled={!dirty || pending} className="w-full">
        {pending && <Loader2 className="animate-spin" />}
        Save changes
      </Button>
    </form>
  );
}
