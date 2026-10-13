import { Suspense } from "react";
import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = { title: "Sign in" };

const COMPANIES = [
  { code: "GT", name: "Galaxy Toyota" },
  { code: "HH", name: "Hans Hyundai" },
  { code: "ACR", name: "Autocar Repair" },
];

export default function LoginPage() {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-slate-900 p-12 text-white lg:flex">
        <div className="flex items-center gap-3 text-2xl font-semibold tracking-tight">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-sm font-bold">
            TSG
          </span>
          TSG Group CRM
        </div>
        <div className="max-w-md space-y-6">
          <h2 className="text-4xl font-semibold leading-tight">Every lead answered in minutes, by AI first.</h2>
          <p className="text-lg text-slate-300">
            Sales, service and insurance for the whole group in one place. People step in where it matters.
          </p>
          <ul className="space-y-2 text-sm text-slate-300">
            {COMPANIES.map((c) => (
              <li key={c.code} className="flex items-center gap-3">
                <span className="w-12 rounded-md bg-white/10 px-2 py-0.5 text-center text-xs font-semibold">
                  {c.code}
                </span>
                {c.name}
              </li>
            ))}
          </ul>
        </div>
        <div className="text-sm text-slate-400">&copy; {new Date().getFullYear()} TSG Group</div>
      </div>
      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm space-y-8">
          <div className="space-y-2">
            <h1 className="text-3xl font-semibold">Sign in</h1>
            <p className="text-sm text-muted-foreground">Use the account your admin created for you.</p>
          </div>
          <Suspense fallback={null}>
            <LoginForm />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
