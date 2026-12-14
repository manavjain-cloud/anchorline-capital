import type { Db } from "@/lib/db/client";
import type { Position } from "@/lib/domain/risk";

export const PILOT_CAPITAL = 100_000;
export const TRADE_TARGET = 20;

export async function portfolio(db: Db) {
  const [latest] = await db.query("select * from portfolio_snapshots order by id desc limit 1");
  const [closed] = await db.query(
    "select coalesce(sum(sell_value - buy_value * sold_qty / nullif(bought_qty,0)),0) as realised from position_lifecycles where sold_qty > 0",
  );
  const positions: Position[] = latest?.positions ?? [];
  return {
    at: latest ? new Date(latest.at) : null,
    equity: latest ? Number(latest.equity) : null,
    cash: latest ? Number(latest.cash) : null,
    buyingPower: latest ? Number(latest.buying_power) : null,
    dayReturnPct: latest?.last_equity ? (latest.equity / latest.last_equity - 1) * 100 : null,
    totalReturnPct: latest ? (latest.equity / PILOT_CAPITAL - 1) * 100 : null,
    realised: Number(closed.realised),
    unrealised: latest ? positions.reduce((s, p) => s + p.unrealizedPl, 0) : null,
    positions,
  };
}

export async function counts(db: Db) {
  const [row] = await db.query(`select
    (select count(*)::int from orders where broker_order_id is not null) as submitted,
    (select count(*)::int from orders where status = 'filled') as filled,
    (select count(*)::int from position_lifecycles where status = 'closed') as completed,
    (select count(*)::int from position_lifecycles where status in ('open','closing','pending_open')) as open,
    (select count(*)::int from trade_signals where status = 'rejected') as rejected,
    (select count(*)::int from trade_signals where status = 'no_trade') as no_trade`);
  return row as { submitted: number; filled: number; completed: number; open: number; rejected: number; no_trade: number };
}

export async function usageByDay(db: Db) {
  return db.query(`select to_char(at at time zone 'America/New_York', 'YYYY-MM-DD') as day, count(*)::int as calls,
      count(*) filter (where not ok)::int as failed, sum(input_tokens)::int as input_tokens, sum(output_tokens)::int as output_tokens
    from model_usage group by 1 order by 1 desc limit 14`);
}

export const COSTS = [
  { item: "Gemini API (free tier, no billing attached)", basis: "estimated", amount: "$0.00" },
  { item: "Alpaca paper trading and IEX market data", basis: "estimated", amount: "$0.00" },
  { item: "Neon, Vercel Hobby, GitHub Actions within free quotas", basis: "estimated", amount: "$0.00" },
  { item: "Invoices from any provider", basis: "unknown", amount: "not retrievable by this system" },
] as const;
