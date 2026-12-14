import { getState } from "@/lib/domain/audit";
import { activeConfig } from "@/lib/domain/config";
import { counts, portfolio, TRADE_TARGET, usageByDay } from "@/lib/pipeline/metrics";
import { money, percent, requireRole, when } from "@/lib/web";
import { Badge, Card, Shell, Source, Stats, Table } from "../ui";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const { user, db } = await requireRole("karthik");
  const [p, c, usage, config] = await Promise.all([portfolio(db), counts(db), usageByDay(db), activeConfig(db)]);
  const [open, orders, rejected, lastRun] = await Promise.all([
    db.query("select l.*, n.url, n.title from position_lifecycles l join news_items n on n.id=l.news_id where l.status in ('pending_open','open','closing') order by l.created_at"),
    db.query("select * from orders order by created_at desc limit 12"),
    db.query("select ticker, decision_reason, created_at from trade_signals where status='rejected' order by created_at desc limit 8"),
    db.query("select * from job_runs order by started_at desc limit 1"),
  ]);
  const [kill, armed, mismatch, warning, heartbeat] = await Promise.all([
    getState<string>(db, "kill_switch"),
    getState(db, "armed"),
    getState<string>(db, "reconciliation_mismatch"),
    getState<string>(db, "starting_equity_warning"),
    getState<string>(db, "heartbeat"),
  ]);
  const enabled = process.env.TRADING_ENABLED === "true";
  const now = Date.now(); // eslint-disable-line react-hooks/purity -- rendered per request on the server

  return (
    <Shell user={user} title="Operations">
      <div className="flex flex-wrap gap-2">
        <Badge tone={armed && enabled ? "good" : "warn"}>{armed && enabled ? "Armed" : !armed ? "Not armed" : "TRADING_ENABLED is false"}</Badge>
        <Badge tone={!kill || kill === "off" ? "good" : "bad"}>Kill switch: {kill ?? "off"}</Badge>
        <Badge tone={lastRun[0]?.status === "ok" ? "good" : "warn"}>Last run: {lastRun[0]?.status ?? "none"} ({when(heartbeat)})</Badge>
        <Badge>Rules version {config.version}</Badge>
      </div>
      {[mismatch && `Broker and ledger disagree, new entries blocked: ${mismatch}`, warning, lastRun[0]?.error].filter(Boolean).map((m) => (
        <p key={m as string} role="alert" className="rounded border border-danger/30 bg-red-50 p-3 text-sm text-danger">{m}</p>
      ))}
      <Stats
        items={[
          ["Portfolio equity", money(p.equity), `Snapshot ${when(p.at)}`],
          ["Cash", money(p.cash), `Buying power ${money(p.buyingPower)}`],
          ["Today", percent(p.dayReturnPct), `Since start ${percent(p.totalReturnPct)}`],
          ["Completed round trips", `${c.completed} / ${TRADE_TARGET}`, "Never forced"],
          ["Realised P&L", money(p.realised)],
          ["Unrealised P&L", money(p.unrealised)],
          ["Orders", `${c.submitted} sent`, `${c.filled} fully filled`],
          ["AI calls", usage[0] ? String(usage[0].calls) : "0", usage[0] ? `on ${usage[0].day}` : "none recorded"],
        ]}
      />
      <Card title="Active positions">
        <Table
          head={["Stock", "State", "Held for", "Must be sold by", "Unrealised", "Opened because of"]}
          empty="No open positions."
          rows={open.map((l) => [
            <b key="t">{l.ticker}</b>,
            l.status,
            l.opened_at ? `${Math.max(0, Math.floor((now - new Date(l.opened_at).getTime()) / 36e5))}h` : "not filled",
            when(l.exit_deadline_at),
            money(p.positions.find((x) => x.ticker === l.ticker)?.unrealizedPl),
            <Source key="s" url={l.url}>{l.title}</Source>,
          ])}
        />
      </Card>
      <Card title="Recent orders">
        <Table
          head={["When", "Side", "Stock", "Qty", "Filled", "Average price", "Status", "Broker reference"]}
          empty="No orders yet."
          rows={orders.map((o) => [when(o.created_at), o.side, o.ticker, o.qty, o.filled_qty, money(o.filled_avg_price), <Badge key="s" tone={o.status === "filled" ? "good" : o.status === "rejected" ? "bad" : "neutral"}>{o.status}</Badge>, o.broker_order_id ?? "none"])}
        />
      </Card>
      <Card title="Proposals the risk gate rejected">
        <Table head={["When", "Stock", "Reason"]} empty="Nothing rejected." rows={rejected.map((r) => [when(r.created_at), r.ticker, r.decision_reason])} />
      </Card>
    </Shell>
  );
}
