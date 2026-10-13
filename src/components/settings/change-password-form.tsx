"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { changePassword } from "@/lib/actions/auth-actions";
import { Button } from "@/components/ui/button";
import { Field, TextInput, useAction } from "./ui";

export function ChangePasswordForm() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const { pending, run } = useAction();
  const mismatch = confirm.length > 0 && confirm !== password;

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (password !== confirm) return;
        run(() => changePassword({ password }), {
          success: "Password changed.",
          onDone: () => {
            setPassword("");
            setConfirm("");
          },
        });
      }}
    >
      <Field label="New password" hint="At least 8 characters.">
        <TextInput
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          minLength={8}
          required
        />
      </Field>
      <Field label="Confirm new password" hint={mismatch ? <span className="text-rose-600">Passwords don&apos;t match.</span> : undefined}>
        <TextInput
          type="password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password"
          required
        />
      </Field>
      <Button type="submit" size="sm" disabled={pending || password.length < 8 || password !== confirm}>
        {pending && <Loader2 className="animate-spin" />} Change password
      </Button>
    </form>
  );
}
