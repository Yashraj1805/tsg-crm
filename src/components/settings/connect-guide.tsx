/**
 * "How to connect" panel for the integrations page. Documentation only --
 * the routes themselves live under src/app/api.
 */

const INTAKE_ONE = `curl -X POST "$CRM_URL/api/intake" \\
  -H "x-api-key: $TSG_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "phone": "9810000001",
    "name": "Rahul Sharma",
    "email": "rahul@example.com",
    "city": "Delhi",
    "pipeline_kind": "new_car",
    "source_code": "cardekho",
    "campaign": "Diwali offer",
    "form_name": "Test drive form",
    "model_name": "Innova Hycross",
    "branch_name": "Okhla Showroom",
    "external_ref": "CD-123456"
  }'`;

const INTAKE_MANY = `curl -X POST "$CRM_URL/api/intake" \\
  -H "x-api-key: $TSG_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"leads": [
    {"phone": "9810000001", "name": "Rahul Sharma", "source_code": "meta_ads"},
    {"phone": "9810000002", "pipeline_kind": "service", "registration_no": "DL01AB1234"}
  ]}'`;

const AI_DUE = `curl "$CRM_URL/api/ai/due?limit=50" \\
  -H "x-api-key: $TSG_API_KEY"`;

const AI_OUTCOME = `curl -X POST "$CRM_URL/api/ai/outcome" \\
  -H "x-api-key: $TSG_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "lead_no": "GT-2610-000123",
    "code": "test_drive_booked",
    "channel": "call",
    "duration_sec": 184,
    "recording_url": "https://provider.example/rec/abc.mp3",
    "transcript": "...",
    "summary": "Wants Hycross ZX, test drive Saturday 11am, has exchange.",
    "extracted": {
      "model_name": "Innova Hycross",
      "budget": 3000000,
      "exchange_required": true,
      "finance_required": false,
      "purchase_timeline": "This month",
      "temperature": "hot"
    }
  }'`;

function Snippet({ title, children, code }: { title: string; children: React.ReactNode; code: string }) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-slate-900">{title}</p>
      <div className="text-xs text-slate-600">{children}</div>
      <pre className="overflow-x-auto rounded-lg bg-slate-900 px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-100">
        {code}
      </pre>
    </div>
  );
}

export function ConnectGuide() {
  return (
    <details className="group rounded-xl border bg-white">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold text-slate-900">
        How to connect <span className="font-normal text-slate-500">— curl examples for providers and developers</span>
      </summary>
      <div className="space-y-5 border-t px-4 py-4">
        <p className="text-xs text-slate-600">
          Every request carries the integration&apos;s key in the <code className="font-mono">x-api-key</code> header. An
          intake key works only on <code className="font-mono">/api/intake</code>; an AI-outcome key only on the{" "}
          <code className="font-mono">/api/ai/*</code> routes. Replace <code className="font-mono">$CRM_URL</code> with
          this CRM&apos;s address.
        </p>
        <Snippet title="POST /api/intake — one lead" code={INTAKE_ONE}>
          Only <code className="font-mono">phone</code> is required. Optional fields: name, email, city, pipeline_kind,
          source_code, campaign, form_name, model_name, branch_name, registration_no, external_ref. Missing source and
          pipeline fall back to the integration&apos;s defaults. Leads are queued and turned into leads within moments;
          a repeat enquiry is merged into the customer&apos;s open lead.
        </Snippet>
        <Snippet title="POST /api/intake — several leads" code={INTAKE_MANY}>
          Send <code className="font-mono">{`{"leads": [...]}`}</code> with the same fields per lead.
        </Snippet>
        <Snippet title="GET /api/ai/due — the AI agent's work list" code={AI_DUE}>
          Open leads handled by the AI whose follow-up is due now, oldest first.
        </Snippet>
        <Snippet title="POST /api/ai/outcome — result of a call or chat" code={AI_OUTCOME}>
          Identify the lead by <code className="font-mono">lead_id</code> or <code className="font-mono">lead_no</code>.{" "}
          <code className="font-mono">code</code> is matched against the outcome rules on the AI &amp; calling page;
          <code className="font-mono"> channel</code> is call, whatsapp or sms.
        </Snippet>
      </div>
    </details>
  );
}
