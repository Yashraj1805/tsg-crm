"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft } from "lucide-react";

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <>
      {pathname !== "/crm/settings" && (
        <Link href="/crm/settings" className="mb-3 inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-primary hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> Settings
        </Link>
      )}
      {children}
    </>
  );
}
