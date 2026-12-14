import { COSTS, usageByDay } from "@/lib/pipeline/metrics";
import { requireRole, when } from "@/lib/web";
import { Badge, Card, Shell, Table } from "../ui";

export const dynamic = "force-dynamic";

export default async function System() {
  const { user, db } = await requireRole("karthik");
  const [usage, runs, days, reports] = await Promise.all([
    usageByDay(db),
    db.query("select * from job_runs order by started_at desc limit 25"),
    db.query(`select to_char(started_at at time zone 'America/New_York','YYYY-MM-DD') as day, count(*)::int as runs,
        count(*) filter (where status <> 'ok')::int as degraded, avg(extract(epoch from finished_at - started_at))::numeric(10,1) as seconds
      from job_runs group by 1 order by 1 desc limit 10`),
    db.query("select * from outbound_reports order by created_at desc limit 10"),
  ]);
  return (
    <Shell user={user} title="Health and cost">
      <Card title="Operating cost">
        <Table head={["Item", "Amount", "Basis"]} empty="" rows={COSTS.map((c) => [c.item, c.amount, <Badge key="b" tone="warn">{c.basis}</Badge>])} />
        <p className="mt-2 text-xs text-muted">Running cost is kept separate from trading returns.</p>
      </Card>
      <Card title="Gemini usage by day">
        <Table head={["Day (New York)", "Calls", "Failed", "Input tokens", "Output tokens"]} empty="No model calls yet." rows={usage.map((u) => [u.day, u.calls, u.failed, u.input_tokens ?? "unknown", u.output_tokens ?? "unknown"])} />
      </Card>
      <Card title="Scheduled runs by day">
        <Table head={["Day (New York)", "Runs", "Degraded", "Average seconds"]} empty="The scheduler has not run." rows={days.map((d) => [d.day, d.runs, d.degraded, d.seconds])} />
      </Card>
      <Card title="Latest runs">
        <Table head={["Started", "Status", "Run id", "Problems"]} empty="No runs." rows={runs.map((r) => [when(r.started_at), <Badge key="s" tone={r.status === "ok" ? "good" : "warn"}>{r.status}</Badge>, r.id.slice(0, 8), r.error ?? ""])} />
      </Card>
      <Card title="Email reports">
        <Table head={["Session", "To", "Subject", "Status", "Sent", "Message id"]} empty="No reports yet." rows={reports.map((r) => [r.session_date, r.recipient, r.subject, r.status, when(r.sent_at), r.provider_message_id ?? r.error ?? ""])} />
      </Card>
    </Shell>
  );
}
