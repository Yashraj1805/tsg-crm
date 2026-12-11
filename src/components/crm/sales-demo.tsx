"use client";

import { cloneElement, useId, useState, useTransition, type FormEvent, type ReactElement, type ReactNode } from "react";
import Link from "next/link";
import { Building2, CheckSquare, Columns3, FlaskConical, Inbox, LayoutDashboard, Plus, Settings2, Users } from "lucide-react";
import { toast } from "sonner";
import { Empty, PageHeader } from "@/components/crm/chips";
import { Button } from "@/components/ui/button";
import { DemoEnquiryProvenance } from "@/components/crm/demo-enquiry-provenance";
import { DemoDealFilters } from "@/components/crm/demo-deal-filters";
import { DemoDealTimeline } from "@/components/crm/demo-deal-timeline";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { dealViewHref, type DealFilters, type DealLayout, type DemoDealRow, type DemoSavedView } from "@/lib/demo-deal-views";
import { openSalesDemo, moveDemoDeal, saveDemoSalesRecord } from "@/lib/actions/demo-sales-actions";
import { DEMO_SALES_OWNERS, SALES_CURRENCIES, demoStageOptions, type DemoAccount, type DemoContact, type DemoDeal, type DemoEnquiry, type DemoPipeline, type DemoPipelineStage, type DemoStageOption } from "@/lib/demo-sales";
import { cn, formatDate } from "@/lib/utils";

type View = "deal" | "contact" | "account";
type Editor =
  | { kind: "deal"; record?: DemoDeal; initialStage?: string; openActivity?: boolean }
  | { kind: "contact"; record?: DemoContact }
  | { kind: "account"; record?: DemoAccount };
type SalesData = {
  accounts: DemoAccount[];
  contacts: DemoContact[];
  deals: DemoDealRow[];
  activityDeal?: DemoDeal;
  enquiries: DemoEnquiry[];
  today: string;
  layout: DealLayout;
  filters: DealFilters;
  views: DemoSavedView[];
  counts: { account_id: string; deal_count: number }[];
  moreStages: string[];
  pipelines: DemoPipeline[];
  stages: DemoStageOption[];
  customStages: DemoPipelineStage[];
  nextHref?: string;
  firstHref?: string;
};

const labels = { deal: "deal", contact: "contact", account: "account" } as const;
const tabs = [
  { id: "deal", label: "Pipeline", icon: Columns3 },
  { id: "contact", label: "Contacts", icon: Users },
  { id: "account", label: "Accounts", icon: Building2 },
] as const;
const selectStyle = "h-10 w-full rounded-md border border-input bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function OpenSalesDemo() {
  const [pending, start] = useTransition();
  return (
    <>
      <PageHeader title="Sales demo" description="A private workspace for fictional accounts, contacts, and deals." />
      <section className="max-w-xl rounded-xl border bg-white p-6 sm:p-8">
        <FlaskConical className="mb-4 h-6 w-6 text-primary" aria-hidden />
        <h2 className="text-lg font-semibold">Try the Sales pipeline</h2>
        <p className="mb-5 mt-2 text-sm text-slate-600">Start with one fictional account, one contact, and two deals. This workspace has no calling or messaging integrations.</p>
        <Button disabled={pending} onClick={() => start(async () => {
          const result = await openSalesDemo();
          if (!result.ok) toast.error(result.error);
        })}>{pending ? "Opening…" : "Open demo workspace"}</Button>
      </section>
    </>
  );
}

export function SalesDemo({
  accounts, contacts, deals, activityDeal, enquiries, today, layout, filters, views, counts, moreStages, nextHref, firstHref, pipelines, stages, customStages,
}: SalesData) {
  const [view, setView] = useState<View>("deal");
  const [editor, setEditor] = useState<Editor | null>(activityDeal ? { kind: "deal", record: activityDeal, openActivity: true } : null);
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const contactById = new Map(contacts.map((contact) => [contact.id, contact]));

  const dealCounts = new Map(counts.map(({ account_id, deal_count }) => [account_id, deal_count]));
  const accountName = (deal: DemoDeal) => deal.account_id ? accountById.get(deal.account_id)?.name : undefined;
  const contactName = (deal: DemoDeal) => deal.contact_id ? contactById.get(deal.contact_id)?.name : undefined;
  const editDeal = (record: DemoDeal) => setEditor({ kind: "deal", record });

  const currentPipelineName = pipelines.find((pipeline) => pipeline.id === filters.pipeline)?.name ?? "Sales";
  const editedDealId = editor?.kind === "deal" ? editor.record?.id : undefined;
  const enquiry = editedDealId ? enquiries.find((item) => item.deal_id === editedDealId) : undefined;

  function newRecord() {
    if (view === "deal" && !accounts.length && !contacts.length) {
      setEditor({ kind: "account" });
      return;
    }
    setEditor({ kind: view });
  }

  return (
    <>
      <PageHeader title="Sales workspace" description="Private demo · Use fictional data only">
        <Button onClick={newRecord}><Plus className="h-4 w-4" /> New {labels[view]}</Button>
      </PageHeader>
      <nav aria-label="Sales workspace" className="mb-5 flex flex-wrap gap-x-1 gap-y-0.5 rounded-xl border bg-white px-2">
        <Link href="/crm/sales-demo/dashboard" className="flex items-center gap-2 border-b-2 border-transparent px-3 py-3 text-sm font-medium text-slate-600 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <LayoutDashboard className="h-4 w-4" aria-hidden />Dashboard
        </Link>
        <Link href="/crm/sales-demo/enquiries" className="flex items-center gap-2 px-3 py-3 text-sm font-medium text-slate-600 hover:text-primary">
          <Inbox className="size-4" aria-hidden />Enquiries
        </Link>
        {tabs.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-current={view === id ? "page" : undefined}
            onClick={() => setView(id)}
            className={cn("flex items-center gap-2 border-b-2 px-3 py-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              view === id ? "border-primary text-primary" : "border-transparent text-slate-600 hover:text-slate-950")}>
            <Icon className="h-4 w-4" aria-hidden />{label}
          </button>
        ))}
        <Link href="/crm/sales-demo/tasks" className="flex items-center gap-2 border-b-2 border-transparent px-3 py-3 text-sm font-medium text-slate-600 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <CheckSquare className="h-4 w-4" aria-hidden />My Tasks
        </Link>
      </nav>
      {view === "deal" && (
        <>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3 rounded-xl border bg-white p-3 sm:p-4">
            <form method="get" action="/crm/sales-demo" className="flex flex-wrap items-end gap-2">
              {layout === "list" && <input type="hidden" name="layout" value="list" />}
              {filters.q && <input type="hidden" name="q" value={filters.q} />}
              {filters.owner && <input type="hidden" name="owner" value={filters.owner} />}
              {filters.followUp && <input type="hidden" name="followUp" value={filters.followUp} />}
              <label className="grid min-w-0 gap-1 text-sm font-medium">Deal pipeline
                <select name="pipeline" key={filters.pipeline ?? "sales"} defaultValue={filters.pipeline ?? ""} className={selectStyle}>
                  <option value="">Sales</option>
                  {pipelines.map((pipeline) => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}
                </select>
              </label>
              <Button type="submit" variant="outline">Open pipeline</Button>
            </form>
            <Button asChild variant="ghost"><Link href="/crm/sales-demo/pipelines"><Settings2 aria-hidden /> Manage pipelines</Link></Button>
          </div>
          <DemoDealFilters key={dealViewHref(layout, filters)} filters={filters} layout={layout} views={views} stages={stages} />
          {layout === "list" ? (
            <section aria-labelledby="sales-list-title">
              <h2 id="sales-list-title" className="mb-3 text-lg font-semibold">Deals List</h2>
              {deals.length ? (
                <ul className="divide-y overflow-hidden rounded-xl border bg-white">
                  {deals.map((deal) => (
                    <li key={deal.id} className="grid grid-cols-2 items-start gap-x-4 gap-y-2 p-4 text-sm lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
                      <div className="col-span-2 min-w-0 lg:col-span-1">
                        <button type="button" onClick={() => editDeal(deal)} className="break-words text-left font-semibold text-primary hover:underline">{deal.title}</button>
                        {(accountName(deal) || contactName(deal)) && (
                          <p className="mt-1 break-words text-xs text-muted-foreground">{[accountName(deal), contactName(deal)].filter(Boolean).join(" · ")}</p>
                        )}
                      </div>
                      <div><span className="block text-xs text-muted-foreground">Stage</span>{stages.find((stage) => stage.id === (deal.pipeline_stage_id ?? deal.stage))?.label}</div>
                      <div><span className="block text-xs text-muted-foreground">Owner</span>{deal.owner_key ? DEMO_SALES_OWNERS[deal.owner_key] : "Unassigned"}</div>
                      <div className="col-span-2 grid grid-cols-2 gap-2 lg:col-span-1 lg:grid-cols-1">
                        <div><span className="block text-xs text-muted-foreground">Next follow-up</span><DealFollowUp due={deal.next_follow_up} today={today} /></div>
                        {deal.amount !== null && <div className="break-words font-medium tabular-nums">{formatDealAmount(deal)}</div>}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : <Empty title="No deals match these filters">Change a filter or reset the view.</Empty>}
              {(firstHref || nextHref) && <nav aria-label="Deals List pages" className="mt-3 flex flex-wrap gap-2">
                {firstHref && <Button asChild variant="outline" size="sm"><a href={firstHref}>First page</a></Button>}
                {nextHref && <Button asChild variant="outline" size="sm"><a href={nextHref}>Next page</a></Button>}
              </nav>}
            </section>
          ) : (
            <section aria-labelledby="sales-pipeline-title">
              <h2 id="sales-pipeline-title" className="mb-3 text-lg font-semibold">{filters.pipeline ? currentPipelineName : "Sales pipeline"}</h2>
              {stages.length === 0 && <Empty title="No stages in this pipeline">
                <Link href="/crm/sales-demo/pipelines" className="text-primary hover:underline">Add a stage</Link>
              </Empty>}
              <div className="grid gap-3 sm:flex sm:snap-x sm:items-start sm:overflow-x-auto sm:pb-4" tabIndex={0} aria-label="Sales pipeline stages" role="region">
                {stages.filter((stage) => !filters.stage || filters.stage === stage.id).map((stage) => {
                  const cards = deals.filter((deal) => (deal.pipeline_stage_id ?? deal.stage) === stage.id);
                  const hasMore = moreStages.includes(stage.id);
                  return (
                    <section key={stage.id} aria-label={stage.label} className="min-w-0 rounded-xl border bg-muted/50 p-3 sm:w-60 sm:shrink-0 sm:snap-start">
                      <div className="mb-3 flex items-center gap-2">
                        <span className={cn("h-2 w-2 rounded-full", stage.dot)} aria-hidden />
                        <h3 className="text-sm font-semibold">{stage.label}</h3>
                        <span className="ml-auto text-xs tabular-nums text-slate-600">{cards.length}{hasMore ? "+" : ""}</span>
                      </div>
                      <div className="space-y-2">
                        {cards.length === 0 && <p className="text-sm text-muted-foreground">No matching deals.</p>}
                        {cards.map((deal) => (
                          <DealCard key={deal.id} deal={deal} account={accountName(deal)}
                            contact={contactName(deal)} today={today} edit={() => editDeal(deal)} stages={stages}
                            editLost={(initialStage) => setEditor({ kind: "deal", record: deal, initialStage })} />
                        ))}
                      </div>
                      {hasMore && <Link href={dealViewHref("list", { ...filters, stage: stage.id })} className="mt-3 block text-sm font-medium text-primary hover:underline">Open stage in Deals List</Link>}
                      <Button type="button" variant="ghost" size="sm" className="mt-2 w-full justify-start"
                        aria-label={`Add deal to ${stage.label}`} onClick={() => {
                          setEditor(accounts.length || contacts.length ? { kind: "deal", initialStage: stage.id } : { kind: "account" });
                        }}><Plus className="h-4 w-4" /> Add deal</Button>
                    </section>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
      {view === "contact" && (contacts.length ? (
        <Directory headers={["Name", "Account", "Email"]}>
          {contacts.map((contact) => (
            <tr key={contact.id}>
              <td className="px-4 py-3">
                <button type="button" className="font-medium text-primary hover:underline" onClick={() => setEditor({ kind: "contact", record: contact })}>{contact.name}</button>
                {contact.job_title && <p className="text-xs text-slate-600">{contact.job_title}</p>}
              </td>
              <td className="px-4 py-3">{contact.account_id ? accountById.get(contact.account_id)?.name : "—"}</td>
              <td className="px-4 py-3">{contact.email || "—"}</td>
            </tr>
          ))}
        </Directory>
      ) : <Empty title="No contacts yet">Add a contact to start keeping track of people.</Empty>)}
      {view === "account" && (accounts.length ? (
        <Directory headers={["Account", "Industry", "Contacts", "Deals"]}>
          {accounts.map((account) => (
            <tr key={account.id}>
              <td className="px-4 py-3"><button type="button" className="font-medium text-primary hover:underline"
                onClick={() => setEditor({ kind: "account", record: account })}>{account.name}</button></td>
              <td className="px-4 py-3">{account.industry || "—"}</td>
              <td className="px-4 py-3 tabular-nums">{contacts.filter((contact) => contact.account_id === account.id).length}</td>
              <td className="px-4 py-3 tabular-nums">{dealCounts.get(account.id) ?? 0}</td>
            </tr>
          ))}
        </Directory>
      ) : <Empty title="No accounts yet">Add an account for a business customer.</Empty>)}
      {editor && <RecordEditor editor={editor} accounts={accounts} contacts={contacts} enquiry={enquiry} pipelines={pipelines} customStages={customStages} initialPipeline={filters.pipeline} close={() => setEditor(null)} />}
    </>
  );
}

function Directory({ headers, children }: { headers: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-white">
      <table className="w-full min-w-[450px] text-left text-sm">
        <thead className="border-b bg-slate-50 text-slate-600">
          <tr>{headers.map((header) => <th key={header} scope="col" className="px-4 py-3 font-medium">{header}</th>)}</tr>
        </thead>
        <tbody className="divide-y">{children}</tbody>
      </table>
    </div>
  );
}

function formatDealAmount(deal: DemoDeal) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: deal.currency }).format(deal.amount ?? 0);
}

function DealFollowUp({ due, today }: { due: string | null; today: string }) {
  if (!due) return <span className="text-muted-foreground">No open follow-up</span>;
  return <time dateTime={due} className={cn(due < today && "font-medium text-rose-700")}>{formatDate(due)}{due < today ? " (overdue)" : ""}</time>;
}

function DealCard({ deal, account, contact, today, edit, editLost, stages }: {
  deal: DemoDealRow; account?: string; contact?: string; today: string; edit: () => void;
  editLost: (stageId: string) => void; stages: DemoStageOption[];
}) {
  const [pending, start] = useTransition();

  return (
    <article className="space-y-2 rounded-md border border-slate-200 bg-white p-3">
      <button type="button" className="block text-left text-sm font-semibold text-primary hover:underline" onClick={edit}>{deal.title}</button>
      <p className="break-words text-xs text-slate-600">{account}{account && contact && <br />}{contact}</p>
      {deal.amount !== null && <p className="text-sm font-medium tabular-nums">{formatDealAmount(deal)}</p>}
      {deal.expected_close && <p className="text-xs text-slate-600">Closes {formatDate(deal.expected_close)}</p>}
      <p className="text-xs text-slate-600">{deal.owner_key ? DEMO_SALES_OWNERS[deal.owner_key] : "Unassigned"}</p>
      <p className="text-xs"><DealFollowUp due={deal.next_follow_up} today={today} /></p>
      <select className={cn(selectStyle, "h-8 px-2 text-xs")} aria-label={`Stage for ${deal.title}`}
        value={deal.pipeline_stage_id ?? deal.stage} disabled={pending} onChange={(event) => {
          const target = stages.find((stage) => stage.id === event.currentTarget.value);
          if (!target) return;
          if (target.outcome === "lost") {
            editLost(target.id);
            return;
          }
          start(async () => {
            const result = await moveDemoDeal(deal.id, { stage: target.outcome, pipeline_stage_id: deal.pipeline_id ? target.id : null });
            if (!result.ok) toast.error(result.error);
            else toast.success("Deal moved");
          });
        }}>
        {stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.label}</option>)}
      </select>
    </article>
  );
}

function Field({ label, children }: { label: string; children: ReactElement<{ id?: string }> }) {
  const id = useId();
  return (
    <div className="grid gap-1.5 text-sm font-medium">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, { id })}
    </div>
  );
}

function RecordEditor({ editor, accounts, contacts, enquiry, pipelines, customStages, initialPipeline, close }: {
  editor: Editor;
  accounts: DemoAccount[];
  contacts: DemoContact[];
  enquiry?: DemoEnquiry;
  pipelines: DemoPipeline[];
  customStages: DemoPipelineStage[];
  initialPipeline: string | null;
  close: () => void;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [account, setAccount] = useState(editor.kind === "deal" ? (editor.record ? editor.record.account_id : accounts[0]?.id) ?? "" : "");
  const [contact, setContact] = useState(editor.kind === "deal" ? editor.record?.contact_id ?? "" : "");
  const deal = editor.kind === "deal" ? editor.record : undefined;
  const [pipeline, setPipeline] = useState(deal ? deal.pipeline_id : initialPipeline);
  const stageOptions = demoStageOptions(pipeline, customStages);
  const [selectedStage, setSelectedStage] = useState(
    (editor.kind === "deal" ? editor.initialStage : undefined) ?? deal?.pipeline_stage_id ?? deal?.stage ?? stageOptions[0]?.id ?? "",
  );
  const stageOption = stageOptions.find((stage) => stage.id === selectedStage);
  const needReason = stageOption?.outcome === "lost"
    && (!deal || deal.stage !== "lost" || (deal.pipeline_stage_id ?? deal.stage) !== selectedStage || Boolean(deal.lost_reason));
  const title = `${editor.record ? "Edit" : "New"} ${labels[editor.kind]}`;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setError("");
    start(async () => {
      const dealFields = editor.kind === "deal" ? {
        stage: stageOption?.outcome, pipeline_id: pipeline ?? "",
        pipeline_stage_id: pipeline ? selectedStage : "",
      } : {};
      const result = await saveDemoSalesRecord({ ...fields, ...dealFields, kind: editor.kind, id: editor.record?.id });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success(editor.record ? "Changes saved" : `${title.slice(4)} created`);
      close();
    });
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !pending) close(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>Use fictional details in this workspace.</DialogDescription></DialogHeader>
        <Tabs defaultValue={editor.kind === "deal" && editor.openActivity ? "activity" : "details"}>
          {editor.kind === "deal" && editor.record && (
            <TabsList aria-label="Deal sections">
              <TabsTrigger value="details" disabled={pending}>Details</TabsTrigger>
              <TabsTrigger value="activity" disabled={pending}>Activity</TabsTrigger>
            </TabsList>
          )}
          <TabsContent value="details" forceMount className="data-[state=inactive]:hidden">
          <form onSubmit={submit} className="grid gap-4">
          {enquiry && <DemoEnquiryProvenance enquiry={enquiry} />}
          {editor.kind === "account" && (
            <>
              <Field label="Account name"><Input name="name" required maxLength={120} defaultValue={editor.record?.name} /></Field>
              <Field label="Industry"><Input name="industry" maxLength={100} defaultValue={editor.record?.industry ?? ""} /></Field>
            </>
          )}
          {editor.kind === "contact" && (
            <>
              <Field label="Contact name"><Input name="name" required maxLength={120} defaultValue={editor.record?.name} /></Field>
              <Field label="Email"><Input name="email" type="email" maxLength={254} defaultValue={editor.record?.email ?? ""} /></Field>
              <Field label="Job title"><Input name="job_title" maxLength={100} defaultValue={editor.record?.job_title ?? ""} /></Field>
              <Field label="Account"><select name="account_id" className={selectStyle} defaultValue={editor.record?.account_id ?? ""}>
                <option value="">No account</option>
                {accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select></Field>
            </>
          )}
          {editor.kind === "deal" && (
            <>
              <Field label="Deal title"><Input name="title" required maxLength={120} defaultValue={editor.record?.title} /></Field>
              <Field label="Account"><select name="account_id" className={selectStyle} value={account}
                onChange={(event) => { setAccount(event.currentTarget.value); setContact(""); }}>
                <option value="">No account (individual)</option>
                {accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select></Field>
              <Field label="Contact"><select name="contact_id" className={selectStyle} value={contact}
                onChange={(event) => setContact(event.currentTarget.value)}>
                <option value="">No contact</option>
                {contacts.filter((item) => item.account_id === (account || null)).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select></Field>
              <Field label="Deal owner"><select name="owner_key" className={selectStyle} defaultValue={editor.record?.owner_key ?? ""}>
                <option value="">Unassigned</option>
                {Object.entries(DEMO_SALES_OWNERS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
              </select></Field>
              <div className="grid grid-cols-[1fr_7rem] gap-3">
                <Field label="Amount"><Input name="amount" type="number" min="0" max="9999999999.99" step="0.01" defaultValue={editor.record?.amount ?? ""} /></Field>
                <Field label="Currency"><select name="currency" className={selectStyle} defaultValue={editor.record?.currency ?? "INR"}>
                  {SALES_CURRENCIES.map((currency) => <option key={currency}>{currency}</option>)}
                </select></Field>
              </div>
              <Field label="Expected close date"><Input name="expected_close" type="date" defaultValue={editor.record?.expected_close ?? ""} /></Field>
              <Field label="Deal pipeline"><select className={selectStyle} value={pipeline ?? ""} onChange={(event) => {
                const next = event.currentTarget.value || null;
                setPipeline(next);
                setSelectedStage(demoStageOptions(next, customStages)[0]?.id ?? "");
              }}>
                <option value="">Sales</option>
                {pipelines.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select></Field>
              <Field label="Stage"><select className={selectStyle} required value={selectedStage}
                onChange={(event) => setSelectedStage(event.currentTarget.value)}>
                {!stageOptions.length && <option value="">Add a stage first</option>}
                {stageOptions.map((stage) => <option key={stage.id} value={stage.id}>{stage.label}</option>)}
              </select></Field>
              {stageOption?.outcome === "lost" && (
                <Field label="Lost reason"><Input name="lost_reason" maxLength={300} required={needReason}
                  defaultValue={deal?.lost_reason ?? ""} placeholder="Why was the deal lost?" /></Field>
              )}
            </>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={pending} onClick={close}>Cancel</Button>
            <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save " + labels[editor.kind]}</Button>
          </div>
          </form>
          </TabsContent>
          {editor.kind === "deal" && editor.record && (
            <TabsContent value="activity"><DemoDealTimeline dealId={editor.record.id} enquiry={enquiry} /></TabsContent>
          )}
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
