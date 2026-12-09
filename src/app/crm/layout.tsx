import { activeCompanyId, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Company, Notification } from "@/lib/types/crm";
import { Sidebar } from "@/components/crm/sidebar";

export const dynamic = "force-dynamic";

export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  const s = await requireUser();
  const supabase = await createClient();
  const [{ data: notifications }, { data: companies }, active] = await Promise.all([
    supabase
      .from("notifications")
      .select("id, title, body, link, created_at, read_at")
      .eq("profile_id", s.id)
      .order("created_at", { ascending: false })
      .limit(15),
    supabase.from("companies").select("*").eq("active", true).order("code"),
    activeCompanyId(s),
  ]);
  const shown = s.company ?? (companies ?? []).find((c: Company) => c.id === active) ?? null;

  return (
    <div className="min-h-screen bg-background lg:flex">
      <a href="#crm-main" className="sr-only z-50 rounded-lg bg-white p-3 focus:not-sr-only focus:fixed focus:left-4 focus:top-3">Skip to content</a>
      <Sidebar
        name={s.profile.full_name}
        role={s.profile.role}
        company={shown}
        companies={(companies ?? []) as Company[]}
        activeCompanyId={active}
        notifications={(notifications ?? []) as Notification[]}
      />
      <main id="crm-main" tabIndex={-1} className="min-w-0 flex-1 outline-none">
        <div className="mx-auto w-full max-w-screen-2xl px-4 pb-12 pt-6 sm:px-6 sm:pt-8 xl:px-9">{children}</div>
      </main>
    </div>
  );
}
