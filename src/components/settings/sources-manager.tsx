"use client";

import { useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { createSource, updateSource } from "@/lib/actions/settings-actions";
import type { LeadSource } from "@/lib/types/crm";
import { titleCase } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ActiveToggle, Field, NativeSelect, Section, TextInput, td, th, useAction } from "./ui";

/** The check list on lead_sources.channel in the schema. */
const SOURCE_CHANNELS = [
  "telephony",
  "whatsapp",
  "chatbot",
  "digital",
  "portal",
  "oem",
  "offline",
  "referral",
  "event",
  "import",
  "other",
] as const;

const channelOptions = SOURCE_CHANNELS.map((c) => ({ value: c, label: c === "oem" ? "OEM" : titleCase(c) }));

export function SourcesManager({ sources }: { sources: LeadSource[] }) {
  const [f, setF] = useState({ code: "", name: "", channel: "digital" });
  const { pending, run } = useAction();
  const codeOk = /^[a-z0-9_]+$/.test(f.code);

  return (
    <div className="space-y-6">
      <Section title="Add a source" description="The code is what integrations send as source_code. It cannot be changed later.">
        <form
          className="grid gap-3 px-4 py-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => createSource(f), {
              success: "Source added.",
              onDone: () => setF({ code: "", name: "", channel: "digital" }),
            });
          }}
        >
          <Field label="Name">
            <TextInput value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. CarDekho" required />
          </Field>
          <Field label="Code" hint={f.code && !codeOk ? "Lowercase letters, digits and _ only." : "e.g. cardekho"}>
            <TextInput
              value={f.code}
              onChange={(e) => setF({ ...f, code: e.target.value.toLowerCase() })}
              className="font-mono"
              required
            />
          </Field>
          <Field label="Channel">
            <NativeSelect value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })} options={channelOptions} />
          </Field>
          <Button type="submit" size="sm" disabled={pending || !codeOk || !f.name.trim()}>
            {pending ? <Loader2 className="animate-spin" /> : <Plus />} Add source
          </Button>
        </form>
      </Section>

      <Section title="Sources">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className={th()}>Name</th>
                <th className={th()}>Code</th>
                <th className={th()}>Channel</th>
                <th className={th()}>Sort</th>
                <th className={th()}>Status</th>
                <th className={th()} />
              </tr>
            </thead>
            <tbody>
              {sources.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-sm text-slate-500">
                    No sources yet.
                  </td>
                </tr>
              )}
              {sources.map((s) => (
                <SourceRow key={s.id} source={s} />
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}

function SourceRow({ source }: { source: LeadSource }) {
  const [name, setName] = useState(source.name);
  const [channel, setChannel] = useState(source.channel);
  const [sort, setSort] = useState(String(source.sort));
  const { pending, run } = useAction();
  const dirty = name !== source.name || channel !== source.channel || sort !== String(source.sort);

  const save = () =>
    run(() => updateSource({ id: source.id, name, channel, active: source.active, sort: Number(sort) || 0 }), {
      success: "Source saved.",
    });
  // Toggling sends the saved values, not unsaved edits in the row.
  const toggle = () =>
    run(() =>
      updateSource({
        id: source.id,
        name: source.name,
        channel: source.channel,
        active: !source.active,
        sort: source.sort,
      })
    );

  return (
    <tr className="border-t">
      <td className={td()}>
        <TextInput value={name} onChange={(e) => setName(e.target.value)} className="h-8 max-w-[16rem]" />
      </td>
      <td className={td("font-mono text-xs text-slate-600")} title="Fixed: integrations send this code">
        {source.code}
      </td>
      <td className={td()}>
        <NativeSelect value={channel} onChange={(e) => setChannel(e.target.value)} options={channelOptions} className="h-8 w-36" />
      </td>
      <td className={td()}>
        <TextInput type="number" min={0} value={sort} onChange={(e) => setSort(e.target.value)} className="h-8 w-20" />
      </td>
      <td className={td()}>
        <ActiveToggle active={source.active} disabled={pending} onToggle={toggle} />
      </td>
      <td className={td("text-right")}>
        <Button size="sm" className="h-8 px-3" disabled={!dirty || pending || !name.trim()} onClick={save}>
          Save
        </Button>
      </td>
    </tr>
  );
}
