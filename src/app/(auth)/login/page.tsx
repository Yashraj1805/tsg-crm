import { Suspense } from "react";
import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-10">
      <div className="w-full max-w-[26rem]">
        <div className="mb-6 flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-lg bg-primary text-sm font-bold text-white">TSG</span>
          <span className="text-lg font-semibold tracking-tight">TSG CRM</span>
        </div>
        <div className="rounded-xl border bg-white p-6 sm:p-8">
          <h1 className="text-2xl font-semibold text-foreground">Sign in to your workspace</h1>
          <p className="mb-6 mt-2 text-sm leading-relaxed text-muted-foreground">Use the account your admin created for you.</p>
          <Suspense fallback={null}>
            <LoginForm />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
