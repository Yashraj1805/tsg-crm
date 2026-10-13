import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ROLE_LABELS } from "@/lib/roles";
import { displayPhone, formatDateTime } from "@/lib/utils";
import { PageHeader } from "@/components/crm/chips";
import { ChangePasswordForm } from "@/components/settings/change-password-form";
import { Section } from "@/components/settings/ui";
import { td, th } from "@/components/settings/styles";

type LoginRow = { id: number; logged_in_at: string; ip: string | null; user_agent: string | null };

export default async function AccountPage() {
  const s = await requireUser();
  const p = s.profile;
  const supabase = await createClient();

  const [historyRes, branchRes, managerRes] = await Promise.all([
    supabase
      .from("login_history")
      .select("id, logged_in_at, ip, user_agent")
      .eq("profile_id", s.id)
      .order("logged_in_at", { ascending: false })
      .limit(20),
    p.branch_id
      ? supabase.from("branches").select("name").eq("id", p.branch_id).maybeSingle()
      : Promise.resolve({ data: null }),
    p.manager_id
      ? supabase.from("profiles").select("full_name").eq("id", p.manager_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const history = (historyRes.data ?? []) as LoginRow[];

  const rows: [string, string][] = [
    ["Name", p.full_name],
    ["Username", p.username],
    ["Email", s.email ?? p.email ?? "—"],
    ["Phone", displayPhone(p.phone)],
    ["Role", ROLE_LABELS[p.role]],
    ["Company", s.company?.name ?? "All companies (TSG)"],
    ["Branch", (branchRes.data as { name: string } | null)?.name ?? (p.company_id ? "Whole company" : "—")],
    ["Manager", (managerRes.data as { full_name: string } | null)?.full_name ?? "—"],
  ];

  return (
    <>
      <PageHeader title="My account" description="Your profile, password and recent sign-ins." />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <Section title="Profile" description="Ask your admin to change your role, branch or manager.">
          <dl className="grid gap-x-6 gap-y-3 px-4 py-4 text-sm sm:grid-cols-2">
            {rows.map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-slate-500">{k}</dt>
                <dd className="font-medium text-slate-900">{v}</dd>
              </div>
            ))}
          </dl>
        </Section>
        <Section title="Change password">
          <div className="px-4 py-4">
            <ChangePasswordForm />
          </div>
        </Section>
      </div>

      <Section title="Recent sign-ins" description="Your last 20. If you don't recognise one, change your password and tell your admin." className="mt-6">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className={th()}>When</th>
                <th className={th()}>IP address</th>
                <th className={th()}>Device / browser</th>
              </tr>
            </thead>
            <tbody>
              {history.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-3 py-8 text-center text-sm text-slate-500">
                    No sign-ins recorded.
                  </td>
                </tr>
              )}
              {history.map((h) => (
                <tr key={h.id} className="border-t">
                  <td className={td("whitespace-nowrap")}>{formatDateTime(h.logged_in_at)}</td>
                  <td className={td("font-mono text-xs text-slate-600")}>{h.ip ?? "—"}</td>
                  <td className={td("max-w-xl truncate text-xs text-slate-500")} title={h.user_agent ?? undefined}>
                    {h.user_agent ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}
