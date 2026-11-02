// Railway's cron feature restarts a whole container per run, which is fine
// for an once-a-day job but wasteful for ones every 5-15 minutes. This
// script replaces Vercel's vercel.json crons array with one small,
// always-on process that calls the exact same API routes on the exact same
// schedule. Deploy it as its own Railway service (see docs/BLUEPRINT.md /
// the PR description for the two-service layout) -- it does not run the
// Next.js app itself, just pings it: node scripts/railway-scheduler.mjs
//
// Required env: SCHEDULER_APP_URL (the web service's URL, ideally its
// Railway private-network address, e.g. http://tsg-crm.railway.internal),
// CRON_SECRET (same value as the web service's).
import cron from "node-cron";

const APP_URL = process.env.SCHEDULER_APP_URL;
const CRON_SECRET = process.env.CRON_SECRET;
if (!APP_URL || !CRON_SECRET) {
  console.error("SCHEDULER_APP_URL and CRON_SECRET are required.");
  process.exit(1);
}

// Same paths and schedules as vercel.json, in UTC (cron's default, and what
// Vercel's own crons ran in).
const JOBS = [
  { path: "/api/cron/process-intake", schedule: "*/5 * * * *" },
  { path: "/api/cron/ai-dispatch", schedule: "*/10 * * * *" },
  { path: "/api/cron/escalations", schedule: "*/15 * * * *" },
  { path: "/api/cron/whatsapp-outreach", schedule: "*/10 * * * *" },
  { path: "/api/cron/daily-automations", schedule: "17 2 * * *" },
];

async function run(job) {
  const url = `${APP_URL}${job.path}`;
  const startedAt = Date.now();
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${CRON_SECRET}` } });
    const body = await res.text();
    const ms = Date.now() - startedAt;
    console.log(`[${new Date().toISOString()}] ${job.path} -> ${res.status} (${ms}ms) ${body.slice(0, 300)}`);
  } catch (err) {
    console.error(`[${new Date().toISOString()}] ${job.path} failed:`, err);
  }
}

for (const job of JOBS) {
  cron.schedule(job.schedule, () => run(job), { timezone: "UTC" });
  console.log(`Scheduled ${job.path} at "${job.schedule}" (UTC)`);
}

console.log(`Scheduler running against ${APP_URL}`);
