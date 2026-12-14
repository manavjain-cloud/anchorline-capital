import { getState } from "@/lib/domain/audit";
import { counts, portfolio, TRADE_TARGET } from "@/lib/pipeline/metrics";
import { money, percent, requireRole, when } from "@/lib/web";
import { Card, Shell, Stats, Table, Trend } from "../ui";

export const dynamic = "force-dynamic";

export default async function Owner() {
  const { user, db } = await requireRole("owner", "karthik");
  const [p, c, history, days, breaches, mismatch, problems] = await Promise.all([
    portfolio(db),
    counts(db),
    db.query("select distinct on (day) to_char(at at time zone 'America/New_York','YYYY-MM-DD') as day, equity from portfolio_snapshots order by day, at desc"),
    db.query(`select s.date, (select count(*)::int from position_lifecycles l where l.entry_session = s.date and l.status <> 'cancelled') as entries
      from market_sessions s where s.date between $1 and $2 and s.open_at <= now() order by s.date`, [process.env.PILOT_START_DATE ?? "2026-12-14", process.env.PILOT_END_DATE ?? "2026-12-18"]),
    db.query("select count(*)::int as n from position_lifecycles where (status <> 'closed' and status <> 'cancelled' and exit_deadline_at < now()) or (closed_at > exit_deadline_at)"),
    getState<string>(db, "reconciliation_mismatch"),
    db.query("select count(*)::int as n from job_runs where status <> 'ok' and started_at > now() - interval '24 hours'"),
  ]);
  const over = p.equity ? p.positions.filter((x) => x.marketValue > p.equity! * 0.1 + 0.01).length : 0;
  return (
    <Shell user={user} title="Portfolio summary">
      <Stats
        items={[
          ["Portfolio value", money(p.equity), `Snapshot ${when(p.at)}`],
          ["Return on $100,000", percent(p.totalReturnPct)],
          ["Realised P&L", money(p.realised)],
          ["Unrealised P&L", money(p.unrealised)],
          ["Completed trades", `${c.completed} of ${TRADE_TARGET}`, `${c.open} open now`],
          ["Proposals turned down", String(c.rejected + c.no_trade), "no good reason or a rule said no"],
          ["Stocks above 10%", String(over), "target 0"],
          ["Late or overdue exits", String(breaches[0].n), "target 0"],
        ]}
      />
      <Card title="Value by day"><Trend points={history.map((h) => ({ day: h.day, value: Number(h.equity) }))} label="Portfolio value" /></Card>
      <Card title="Activity by pilot day">
        <Table head={["Trading day", "New positions"]} empty="No pilot session recorded yet." rows={days.map((d) => [d.date, d.entries || "No trade"])} />
      </Card>
      <Card title="Major issues">
        <p className="text-sm">{mismatch ? "The broker account and the records disagree; new buying is blocked." : "No reconciliation problem."} {problems[0].n} scheduled run(s) reported problems in the last 24 hours.</p>
      </Card>
    </Shell>
  );
}
