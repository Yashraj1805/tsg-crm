"use client";

import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Download, FileSpreadsheet, Loader2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { importLeadsChunk } from "@/lib/actions/import-actions";
import { autoMap, IMPORT_FIELDS, rowToPayload, type ColumnMapping, type ImportField } from "@/lib/import-map";
import { formatCount } from "@/lib/utils";

const MAX_ROWS = 50_000;
const CHUNK = 500;
const PREVIEW_ROWS = 10;
const SHOWN_ERRORS = 200;
const IGNORE = "__ignore";
const NO_SOURCE = "__none";

type Option = { id: string; name: string };
type CompanyOption = Option & { code: string };
type ScopedOption = Option & { company_id: string };

type SheetRow = Record<string, unknown>;
type Parsed = { fileName: string; headers: string[]; rows: SheetRow[] };
type RowError = { row: number; error: string };
type Totals = { done: number; created: number; duplicates: number; errors: RowError[] };

const FIELD_KEYS = Object.keys(IMPORT_FIELDS) as ImportField[];

/** The sheet's own row number. SheetJS tags each object with its 0-based row. */
function sheetRowNumber(row: SheetRow, index: number): number {
  const n = (row as { __rowNum__?: unknown }).__rowNum__;
  return typeof n === "number" ? n + 1 : index + 2;
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function ImportWizard({
  companies,
  pipelines,
  sources,
  fixedCompany,
}: {
  companies: CompanyOption[];
  pipelines: ScopedOption[];
  sources: ScopedOption[];
  fixedCompany: boolean;
}) {
  const [companyId, setCompanyId] = useState(fixedCompany ? (companies[0]?.id ?? "") : "");
  const companyPipelines = useMemo(() => pipelines.filter((p) => p.company_id === companyId), [pipelines, companyId]);
  const companySources = useMemo(() => sources.filter((x) => x.company_id === companyId), [sources, companyId]);
  const [pipelineId, setPipelineId] = useState(companyPipelines[0]?.id ?? "");
  const [sourceId, setSourceId] = useState("");

  const [parsing, setParsing] = useState(false);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const fileInput = useRef<HTMLInputElement>(null);

  const [running, setRunning] = useState(false);
  const [stopped, setStopped] = useState<string | null>(null);
  const [totals, setTotals] = useState<Totals | null>(null);
  const cancelRef = useRef(false);

  const hasPhone = Object.values(mapping).includes("phone");
  const base = useMemo(() => {
    const b: Record<string, unknown> = { company_id: companyId, pipeline_id: pipelineId };
    if (sourceId) b.source_id = sourceId;
    return b;
  }, [companyId, pipelineId, sourceId]);

  const mappedFields = FIELD_KEYS.filter((f) => Object.values(mapping).includes(f));
  const preview = useMemo(
    () =>
      parsed
        ? parsed.rows.slice(0, PREVIEW_ROWS).map((r, i) => rowToPayload(r, mapping, {}, sheetRowNumber(r, i)))
        : [],
    [parsed, mapping]
  );

  function pickCompany(id: string) {
    setCompanyId(id);
    setPipelineId(pipelines.find((p) => p.company_id === id)?.id ?? "");
    setSourceId("");
  }

  function setField(header: string, value: string) {
    const field = (value === IGNORE ? "" : value) as ImportField | "";
    setMapping((m) => {
      const next: ColumnMapping = { ...m };
      // One column per field: picking a field takes it off any other column.
      if (field) for (const h of Object.keys(next)) if (next[h] === field) next[h] = "";
      next[header] = field;
      return next;
    });
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
      toast.error("Choose an .xlsx, .xls or .csv file.");
      return;
    }
    setParsing(true);
    setParsed(null);
    setTotals(null);
    setStopped(null);
    try {
      const XLSX = await import("xlsx");
      const buf = await file.arrayBuffer();
      // sheetRows stops a huge file from being parsed in full just to be
      // rejected; !fullref still tells us how big it really was.
      const wb = XLSX.read(buf, { type: "array", sheetRows: MAX_ROWS + 2 });
      const ws = wb.Sheets[wb.SheetNames[0]];
      if (!ws) throw new Error("The file has no sheets.");
      const ref = (ws["!fullref"] as string | undefined) ?? ws["!ref"];
      if (ref) {
        const range = XLSX.utils.decode_range(ref);
        if (range.e.r - range.s.r > MAX_ROWS) {
          toast.error(
            `This file has more than ${formatCount(MAX_ROWS)} rows. Split it into smaller files and import them one by one.`
          );
          return;
        }
      }
      const rows = XLSX.utils.sheet_to_json<SheetRow>(ws, { defval: "", raw: true });
      if (rows.length === 0) {
        toast.error("No rows found under the header row.");
        return;
      }
      if (rows.length > MAX_ROWS) {
        toast.error(`This file has more than ${formatCount(MAX_ROWS)} rows. Split it and import the parts.`);
        return;
      }
      const headers = Object.keys(rows[0]);
      setParsed({ fileName: file.name, headers, rows });
      setMapping(autoMap(headers));
    } catch (e) {
      toast.error(e instanceof Error ? `Could not read the file: ${e.message}` : "Could not read the file.");
    } finally {
      setParsing(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function runImport() {
    if (!parsed || !companyId || !pipelineId || !hasPhone) return;
    cancelRef.current = false;
    setRunning(true);
    setStopped(null);
    const t: Totals = { done: 0, created: 0, duplicates: 0, errors: [] };
    setTotals({ ...t });

    for (let start = 0; start < parsed.rows.length; start += CHUNK) {
      if (cancelRef.current) {
        setStopped(`Cancelled. Rows from sheet row ${sheetRowNumber(parsed.rows[start], start)} on were not imported.`);
        break;
      }
      const slice = parsed.rows.slice(start, start + CHUNK);
      const payload = slice.map((r, i) => rowToPayload(r, mapping, base, sheetRowNumber(r, start + i)));
      let res: Awaited<ReturnType<typeof importLeadsChunk>>;
      try {
        res = await importLeadsChunk(payload);
      } catch {
        res = { ok: false, error: "Network error." };
      }
      if (!res.ok) {
        setStopped(
          `Stopped at sheet row ${sheetRowNumber(slice[0], start)}: ${res.error} Rows from there on were not imported.`
        );
        toast.error(res.error);
        break;
      }
      const d = res.data ?? { created: 0, duplicates: 0, errors: [] };
      t.done += slice.length;
      t.created += d.created;
      t.duplicates += d.duplicates;
      t.errors = t.errors.concat(d.errors);
      setTotals({ ...t, errors: t.errors });
    }

    setRunning(false);
    if (t.done === parsed.rows.length) {
      toast.success(`Import finished: ${formatCount(t.created)} new, ${formatCount(t.duplicates)} merged.`);
    }
  }

  function downloadErrors() {
    if (!totals?.errors.length) return;
    const lines = ["row,error", ...totals.errors.map((e) => `${e.row},${csvCell(e.error)}`)];
    const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(parsed?.fileName ?? "import").replace(/\.[^.]+$/, "")}-errors.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function reset() {
    setParsed(null);
    setMapping({});
    setTotals(null);
    setStopped(null);
  }

  const total = parsed?.rows.length ?? 0;
  const pct = totals && total ? Math.round((totals.done / total) * 100) : 0;
  const finished = !!totals && !running;

  return (
    <div className="space-y-6">
      {/* 1-2. Where the leads go */}
      <section className="rounded-xl border bg-white p-5">
        <h2 className="mb-4 text-sm font-semibold text-slate-700">1. Where the leads go</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label>Company</Label>
            {fixedCompany ? (
              <div className="flex h-11 items-center rounded-xl border bg-slate-50 px-4 text-sm">
                {companies[0]?.name ?? "No company on your profile"}
              </div>
            ) : (
              <Select value={companyId} onValueChange={pickCompany} disabled={running}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose a company" />
                </SelectTrigger>
                <SelectContent>
                  {companies.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.code} · {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Pipeline</Label>
            <Select value={pipelineId} onValueChange={setPipelineId} disabled={running || !companyId}>
              <SelectTrigger>
                <SelectValue placeholder={companyId ? "Choose a pipeline" : "Choose a company first"} />
              </SelectTrigger>
              <SelectContent>
                {companyPipelines.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Default source (optional)</Label>
            <Select
              value={sourceId || NO_SOURCE}
              onValueChange={(v) => setSourceId(v === NO_SOURCE ? "" : v)}
              disabled={running || !companyId}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_SOURCE}>None — use the Source column if mapped</SelectItem>
                {companySources.map((x) => (
                  <SelectItem key={x.id} value={x.id}>
                    {x.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </section>

      {/* 3. File */}
      <section className="rounded-xl border bg-white p-5">
        <h2 className="mb-4 text-sm font-semibold text-slate-700">2. File</h2>
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={fileInput}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => onFile(e.target.files?.[0])}
          />
          <Button
            variant="outline"
            onClick={() => fileInput.current?.click()}
            disabled={parsing || running || !companyId || !pipelineId}
          >
            {parsing ? <Loader2 className="animate-spin" /> : <Upload />}
            {parsed ? "Choose another file" : "Choose file"}
          </Button>
          {parsed ? (
            <span className="inline-flex items-center gap-2 text-sm text-slate-600">
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              {parsed.fileName} · {formatCount(parsed.rows.length)} rows · {parsed.headers.length} columns
            </span>
          ) : (
            <span className="text-sm text-slate-500">
              .xlsx, .xls or .csv, up to {formatCount(MAX_ROWS)} rows. The first sheet is read; row 1 must be the
              headers.
            </span>
          )}
        </div>
      </section>

      {parsed && (
        <>
          {/* 4. Mapping */}
          <section className="rounded-xl border bg-white p-5">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-700">3. Match the columns</h2>
              {!hasPhone && <p className="text-sm text-rose-600">Map one column to Phone to continue.</p>}
            </div>
            <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">
              {parsed.headers.map((h) => (
                <div key={h} className="flex items-center gap-3">
                  <span className="w-40 shrink-0 truncate text-sm text-slate-700" title={h}>
                    {h}
                  </span>
                  <Select value={mapping[h] || IGNORE} onValueChange={(v) => setField(h, v)} disabled={running}>
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={IGNORE}>Ignore</SelectItem>
                      {FIELD_KEYS.map((f) => (
                        <SelectItem key={f} value={f}>
                          {IMPORT_FIELDS[f].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
          </section>

          {/* 5. Preview */}
          <section className="rounded-xl border bg-white">
            <h2 className="px-5 pt-5 text-sm font-semibold text-slate-700">
              4. Preview <span className="font-normal text-slate-500">— first {Math.min(PREVIEW_ROWS, total)} rows</span>
            </h2>
            {mappedFields.length === 0 ? (
              <p className="px-5 py-6 text-sm text-slate-500">No columns mapped yet.</p>
            ) : (
              <Table className="mt-3 text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead className="h-9 px-3">Row</TableHead>
                    {mappedFields.map((f) => (
                      <TableHead key={f} className="h-9 px-3">
                        {IMPORT_FIELDS[f].label}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.map((p) => (
                    <TableRow key={String(p._row)}>
                      <TableCell className="px-3 py-2 text-slate-400">{String(p._row)}</TableCell>
                      {mappedFields.map((f) => (
                        <TableCell key={f} className="max-w-[16rem] truncate px-3 py-2">
                          {p[f] === undefined ? <span className="text-slate-300">—</span> : String(p[f])}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </section>

          {/* 6. Import */}
          <section className="rounded-xl border bg-white p-5">
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={runImport} disabled={running || !hasPhone || !companyId || !pipelineId}>
                {running ? <Loader2 className="animate-spin" /> : <Upload />}
                {running ? "Importing…" : `Import ${formatCount(total)} rows`}
              </Button>
              {running && (
                <Button variant="outline" onClick={() => (cancelRef.current = true)}>
                  <X /> Cancel
                </Button>
              )}
              {finished && (
                <Button variant="ghost" onClick={reset}>
                  Start over
                </Button>
              )}
            </div>

            {totals && (
              <div className="mt-5 space-y-4">
                <div>
                  <div className="mb-1 flex justify-between text-xs text-slate-500">
                    <span>
                      {formatCount(totals.done)} of {formatCount(total)} rows
                    </span>
                    <span>{pct}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <dl className="grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-lg bg-emerald-50 p-3">
                    <dt className="text-xs text-emerald-700">Created</dt>
                    <dd className="text-xl font-semibold text-emerald-800">{formatCount(totals.created)}</dd>
                  </div>
                  <div className="rounded-lg bg-sky-50 p-3">
                    <dt className="text-xs text-sky-700">Merged as duplicates</dt>
                    <dd className="text-xl font-semibold text-sky-800">{formatCount(totals.duplicates)}</dd>
                  </div>
                  <div className="rounded-lg bg-rose-50 p-3">
                    <dt className="text-xs text-rose-700">Errors</dt>
                    <dd className="text-xl font-semibold text-rose-800">{formatCount(totals.errors.length)}</dd>
                  </div>
                </dl>
                {stopped && <p className="text-sm text-amber-700">{stopped}</p>}
              </div>
            )}
          </section>

          {totals && totals.errors.length > 0 && (
            <section className="rounded-xl border bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-5">
                <h2 className="text-sm font-semibold text-slate-700">
                  Rows that were not imported
                  {totals.errors.length > SHOWN_ERRORS && (
                    <span className="font-normal text-slate-500">
                      {" "}
                      — first {SHOWN_ERRORS} shown, all in the CSV
                    </span>
                  )}
                </h2>
                <Button size="sm" variant="outline" onClick={downloadErrors}>
                  <Download /> Download errors CSV
                </Button>
              </div>
              <Table className="mt-3 text-xs" wrapperClassName="max-h-96 overflow-y-auto">
                <TableHeader>
                  <TableRow>
                    <TableHead className="h-9 w-24 px-3">Row</TableHead>
                    <TableHead className="h-9 px-3">Error</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {totals.errors.slice(0, SHOWN_ERRORS).map((e, i) => (
                    <TableRow key={`${e.row}-${i}`}>
                      <TableCell className="px-3 py-2 tabular-nums">{e.row}</TableCell>
                      <TableCell className="px-3 py-2 text-rose-700">{e.error}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </section>
          )}
        </>
      )}
    </div>
  );
}
