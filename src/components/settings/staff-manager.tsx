"use client";

import { useState } from "react";
import { KeyRound, Loader2, Pencil, Plus } from "lucide-react";
import { createStaff, resetStaffPassword, updateStaff } from "@/lib/actions/staff-actions";
import { ROLE_LABELS } from "@/lib/roles";
import type { AppRole, Profile } from "@/lib/types/crm";
import { displayPhone } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ActiveToggle, Check, Field, NativeSelect, Section, TextInput, td, th, useAction } from "./ui";

type Opt = { id: string; name: string };

export function StaffManager({
  staff,
  groupAdmins,
  branches,
  roles,
  meId,
  isGroupAdmin,
}: {
  staff: Profile[];
  groupAdmins: Profile[];
  branches: Opt[];
  roles: AppRole[];
  meId: string;
  isGroupAdmin: boolean;
}) {
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Profile | null>(null);
  const [resetting, setResetting] = useState<Profile | null>(null);

  const branchName = new Map(branches.map((b) => [b.id, b.name]));
  const person = new Map([...staff, ...groupAdmins].map((p) => [p.id, p.full_name]));
  const managers = staff.filter((p) => p.active).map((p) => ({ id: p.id, name: p.full_name }));

  const rows = (list: Profile[]) =>
    list.map((p) => (
      <tr key={p.id} className="border-t hover:bg-slate-50/60">
        <td className={td()}>
          <div className="font-medium text-slate-900">
            {p.full_name}
            {p.id === meId && <span className="ml-1.5 text-xs font-normal text-slate-400">(you)</span>}
          </div>
          <div className="text-xs text-slate-500">
            {p.email ?? "—"}
            {p.phone ? ` · ${displayPhone(p.phone)}` : ""}
          </div>
        </td>
        <td className={td("font-mono text-xs text-slate-600")}>{p.username}</td>
        <td className={td()}>{ROLE_LABELS[p.role]}</td>
        <td className={td("text-slate-600")}>{p.branch_id ? branchName.get(p.branch_id) ?? "—" : "—"}</td>
        <td className={td("text-slate-600")}>{p.manager_id ? person.get(p.manager_id) ?? "—" : "—"}</td>
        <td className={td()}>
          <ActiveToggle active={p.active} />
        </td>
        <td className={td("whitespace-nowrap text-right")}>
          <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => setEditing(p)}>
            <Pencil /> Edit
          </Button>
          <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => setResetting(p)}>
            <KeyRound /> Password
          </Button>
        </td>
      </tr>
    ));

  return (
    <Section
      title="Staff"
      description="Logins and roles. Deactivated staff can no longer sign in or see data."
      actions={
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus /> Add staff
        </Button>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className={th()}>Name</th>
              <th className={th()}>Username</th>
              <th className={th()}>Role</th>
              <th className={th()}>Branch</th>
              <th className={th()}>Manager</th>
              <th className={th()}>Status</th>
              <th className={th()} />
            </tr>
          </thead>
          <tbody>
            {staff.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-sm text-slate-500">
                  No staff yet.
                </td>
              </tr>
            )}
            {rows(staff)}
            {isGroupAdmin && groupAdmins.length > 0 && (
              <>
                <tr className="border-t bg-slate-50">
                  <td colSpan={7} className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Group admins (all companies)
                  </td>
                </tr>
                {rows(groupAdmins)}
              </>
            )}
          </tbody>
        </table>
      </div>

      <CreateStaffDialog
        open={creating}
        onOpenChange={setCreating}
        roles={roles}
        branches={branches}
        managers={managers}
      />
      {editing && (
        <EditStaffDialog
          key={editing.id}
          person={editing}
          onClose={() => setEditing(null)}
          roles={roles}
          branches={branches}
          managers={managers.filter((m) => m.id !== editing.id)}
          isMe={editing.id === meId}
        />
      )}
      {resetting && <ResetPasswordDialog key={resetting.id} person={resetting} onClose={() => setResetting(null)} />}
    </Section>
  );
}

function CreateStaffDialog({
  open,
  onOpenChange,
  roles,
  branches,
  managers,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  roles: AppRole[];
  branches: Opt[];
  managers: Opt[];
}) {
  const blank = {
    full_name: "",
    username: "",
    email: "",
    phone: "",
    role: "sales_consultant" as AppRole,
    branch_id: "",
    manager_id: "",
    password: "",
  };
  const [f, setF] = useState(blank);
  const { pending, run } = useAction();
  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF((v) => ({ ...v, [k]: e.target.value }));
  const isGroupRole = f.role === "group_admin";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    run(() => createStaff({ ...f, branch_id: isGroupRole ? "" : f.branch_id, manager_id: isGroupRole ? "" : f.manager_id }), {
      success: `${f.full_name} can now sign in as ${f.username.toLowerCase()}.`,
      onDone: () => {
        setF(blank);
        onOpenChange(false);
      },
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Add staff</DialogTitle>
          <DialogDescription>Creates their login. Share the initial password with them privately.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name">
            <TextInput value={f.full_name} onChange={set("full_name")} required />
          </Field>
          <Field label="Username" hint="Used to sign in. Lowercase, no spaces.">
            <TextInput value={f.username} onChange={set("username")} autoComplete="off" required />
          </Field>
          <Field label="Email">
            <TextInput type="email" value={f.email} onChange={set("email")} required />
          </Field>
          <Field label="Phone">
            <TextInput value={f.phone} onChange={set("phone")} />
          </Field>
          <Field label="Role">
            <NativeSelect
              value={f.role}
              onChange={set("role")}
              options={roles.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
            />
          </Field>
          {!isGroupRole ? (
            <Field label="Branch">
              <NativeSelect
                value={f.branch_id}
                onChange={set("branch_id")}
                placeholder="Whole company"
                options={branches.map((b) => ({ value: b.id, label: b.name }))}
              />
            </Field>
          ) : (
            <p className="self-end pb-2 text-xs text-slate-500">Group admins see every company and have no branch.</p>
          )}
          {!isGroupRole && (
            <Field label="Manager">
              <NativeSelect
                value={f.manager_id}
                onChange={set("manager_id")}
                placeholder="None"
                options={managers.map((m) => ({ value: m.id, label: m.name }))}
              />
            </Field>
          )}
          <Field label="Initial password" hint="At least 8 characters.">
            <TextInput type="password" value={f.password} onChange={set("password")} autoComplete="new-password" minLength={8} required />
          </Field>
          <DialogFooter className="gap-2 sm:col-span-2">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />} Create login
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditStaffDialog({
  person,
  onClose,
  roles,
  branches,
  managers,
  isMe,
}: {
  person: Profile;
  onClose: () => void;
  roles: AppRole[];
  branches: Opt[];
  managers: Opt[];
  isMe: boolean;
}) {
  const [role, setRole] = useState<AppRole>(person.role);
  const [branchId, setBranchId] = useState(person.branch_id ?? "");
  const [managerId, setManagerId] = useState(person.manager_id ?? "");
  const [active, setActive] = useState(person.active);
  const { pending, run } = useAction();
  const roleOptions = roles.includes(person.role) ? roles : [person.role, ...roles];
  const isGroupRole = role === "group_admin";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    run(
      () =>
        updateStaff({
          id: person.id,
          role,
          branch_id: isGroupRole ? "" : branchId,
          manager_id: isGroupRole ? "" : managerId,
          active,
        }),
      { success: "Saved.", onDone: onClose }
    );
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Edit {person.full_name}</DialogTitle>
          <DialogDescription>
            {person.username}
            {isMe && " · You cannot change your own role or deactivate yourself."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <Field label="Role">
            <NativeSelect
              value={role}
              disabled={isMe}
              onChange={(e) => setRole(e.target.value as AppRole)}
              options={roleOptions.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
            />
          </Field>
          {!isGroupRole && (
            <>
              <Field label="Branch">
                <NativeSelect
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  placeholder="Whole company"
                  options={branches.map((b) => ({ value: b.id, label: b.name }))}
                />
              </Field>
              <Field label="Manager">
                <NativeSelect
                  value={managerId}
                  onChange={(e) => setManagerId(e.target.value)}
                  placeholder="None"
                  options={managers.map((m) => ({ value: m.id, label: m.name }))}
                />
              </Field>
            </>
          )}
          <Check label="Active (can sign in)" checked={active} disabled={isMe} onChange={setActive} />
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordDialog({ person, onClose }: { person: Profile; onClose: () => void }) {
  const [password, setPassword] = useState("");
  const { pending, run } = useAction();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    run(() => resetStaffPassword({ id: person.id, password }), {
      success: `Password reset for ${person.full_name}.`,
      onDone: onClose,
    });
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Reset password</DialogTitle>
          <DialogDescription>
            Sets a new password for {person.full_name}. Share it with them privately.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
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
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={pending || password.length < 8}>
              {pending && <Loader2 className="animate-spin" />} Reset password
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
