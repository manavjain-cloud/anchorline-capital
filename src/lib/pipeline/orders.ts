import { randomUUID } from "node:crypto";
import { audit, getState } from "@/lib/domain/audit";
import { exitDeadline } from "@/lib/domain/calendar";
import { activeConfig } from "@/lib/domain/config";
import { evaluateEntry, excessShares, type Position } from "@/lib/domain/risk";
import { SCORE_VERSION, sourceScore, weightedConfidence } from "@/lib/domain/scoring";
import type { Db, Row } from "@/lib/db/client";
import type { BrokerOrder } from "@/lib/providers/types";
import { killSwitch, type Ctx } from "./context";
import { checkLedger, marketState, syncAccount } from "./market";

export const TERMINAL = ["filled", "canceled", "expired", "rejected", "done_for_day", "replaced"];
const STALE_BUY_MINUTES = 10;
const MAX_ENTRIES_PER_RUN = 5;
// More than are bought per run, so ideas waiting for a better quote cannot block the ones ranked below them.
const SIGNALS_PER_RUN = 30;

interface Intent {
  clientOrderId: string;
  lifecycleId: string;
  ticker: string;
  side: "buy" | "sell";
  type: "market" | "limit";
  qty: number;
  limitPrice?: number;
  reason: string;
}

async function saveIntent(db: Db, at: Date, o: Intent) {
  await db.query(
    `insert into orders (client_order_id, lifecycle_id, ticker, side, type, qty, limit_price, status, reason, created_at, updated_at)
     values ($1,$2,$3,$4,$5,$6,$7,'intent',$8,$9,$9)`,
    [o.clientOrderId, o.lifecycleId, o.ticker, o.side, o.type, o.qty, o.limitPrice ?? null, o.reason, at],
  );
  await audit(db, at, "system", "order_intent", o.clientOrderId, o);
}

/** Submits once. After any error the broker is asked what happened; it is never resent blindly. */
async function send(ctx: Ctx, o: Intent) {
  let placed: BrokerOrder | null = null;
  try {
    placed = await ctx.broker!.submit(o);
  } catch (e) {
    const message = (e as Error).message.slice(0, 300);
    try {
      placed = await ctx.broker!.orderByClientId(o.clientOrderId);
      if (!placed) await markOrder(ctx, o.clientOrderId, "rejected", message);
    } catch {
      await markOrder(ctx, o.clientOrderId, "unknown", message);
    }
    await audit(ctx.db, ctx.now(), "system", "order_submit_error", o.clientOrderId, message);
  }
  if (placed) await apply(ctx, o.clientOrderId, placed);
  else await settle(ctx, o.lifecycleId);
}

async function markOrder(ctx: Ctx, clientOrderId: string, status: string, error?: string) {
  await ctx.db.query("update orders set status=$2, error=$3, updated_at=$4 where client_order_id=$1", [clientOrderId, status, error ?? null, ctx.now()]);
}

/** Records new fills and moves the lifecycle on. Positions change only on broker-confirmed fills. */
async function apply(ctx: Ctx, clientOrderId: string, b: BrokerOrder) {
  const now = ctx.now();
  const lifecycleId = await ctx.db.tx(async (t) => {
    const [o] = await t.query("select * from orders where client_order_id=$1 for update", [clientOrderId]);
    const delta = b.filledQty - o.filled_qty;
    if (delta > 0 && b.filledAvgPrice) {
      const price = (b.filledQty * b.filledAvgPrice - o.filled_qty * (o.filled_avg_price ?? 0)) / delta;
      await t.query("insert into fills (client_order_id, qty, price, cumulative_qty, at) values ($1,$2,$3,$4,$5) on conflict do nothing", [
        clientOrderId, delta, price, b.filledQty, now,
      ]);
      const [qtyCol, valueCol] = o.side === "buy" ? ["bought_qty", "buy_value"] : ["sold_qty", "sell_value"];
      await t.query(`update position_lifecycles set ${qtyCol} = ${qtyCol} + $2, ${valueCol} = ${valueCol} + $3 where id=$1`, [o.lifecycle_id, delta, delta * price]);
      await audit(t, now, "broker", "fill", clientOrderId, { qty: delta, price });
    }
    await t.query("update orders set broker_order_id=$2, status=$3, filled_qty=$4, filled_avg_price=$5, updated_at=$6 where client_order_id=$1", [
      clientOrderId, b.id, b.status, b.filledQty, b.filledAvgPrice, now,
    ]);
    return o.lifecycle_id as string;
  });
  await settle(ctx, lifecycleId);
}

async function settle(ctx: Ctx, lifecycleId: string) {
  const now = ctx.now();
  const [l] = await ctx.db.query("select * from position_lifecycles where id=$1", [lifecycleId]);
  if (!l || l.status === "closed" || l.status === "cancelled") return;
  const orders = await ctx.db.query("select side, status from orders where lifecycle_id=$1", [lifecycleId]);
  const live = (side: string) => orders.some((o) => o.side === side && !TERMINAL.includes(o.status));
  let status: string;
  if (l.bought_qty === 0) status = live("buy") ? "pending_open" : "cancelled";
  else if (l.sold_qty >= l.bought_qty && !live("buy")) status = "closed";
  else status = live("sell") ? "closing" : "open";
  await ctx.db.query(
    `update position_lifecycles set status=$2, opened_at = coalesce(opened_at, case when bought_qty > 0 then $3::timestamptz end),
       closed_at = case when $2 = 'closed' then $3::timestamptz else closed_at end where id=$1`,
    [lifecycleId, status, now],
  );
  if (status !== l.status) await audit(ctx.db, now, "system", `position_${status}`, lifecycleId, { ticker: l.ticker });
  if (status === "closed") await scoreSource(ctx, lifecycleId);
}

/** Source trust moves only on closed outcomes, one history row per source per position. */
async function scoreSource(ctx: Ctx, lifecycleId: string) {
  await ctx.db.tx(async (t) => {
    const [l] = await t.query(
      `select l.*, n.source_id, ts.action, s.score from position_lifecycles l
       join news_items n on n.id = l.news_id join sources s on s.id = n.source_id join trade_signals ts on ts.id = l.signal_id where l.id=$1`,
      [lifecycleId],
    );
    const pnl = l.sell_value - l.buy_value * (l.sold_qty / l.bought_qty);
    const win = pnl > 0;
    const prior = await t.query("select outcome from source_score_history where source_id=$1", [l.source_id]);
    const total = prior.length + 1;
    const after = sourceScore(prior.filter((p) => p.outcome === "win").length + (win ? 1 : 0), total);
    const detail = {
      realisedPnl: pnl,
      predicted: "up",
      observedMovePct: (l.sell_value / l.sold_qty / (l.buy_value / l.bought_qty) - 1) * 100,
      heldMinutes: Math.round((ctx.now().getTime() - new Date(l.opened_at).getTime()) / 60_000),
      exitReason: l.exit_reason,
    };
    const inserted = await t.query(
      `insert into source_score_history (source_id, lifecycle_id, outcome, score_before, score_after, observations, formula_version, detail, at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict do nothing returning id`,
      [l.source_id, lifecycleId, win ? "win" : "loss", l.score, after, total, SCORE_VERSION, JSON.stringify(detail), ctx.now()],
    );
    if (inserted.length) await t.query("update sources set score=$2, observations=$3 where id=$1", [l.source_id, after, total]);
  });
}

/** Brings every unfinished order up to date with the broker. */
export async function reconcile(ctx: Ctx): Promise<{ checked: number; errors: string[] }> {
  const open = await ctx.db.query("select * from orders where status <> all($1)", [TERMINAL]);
  const errors: string[] = [];
  const kill = await killSwitch(ctx.db);
  for (const o of open) {
    try {
      let b = await ctx.broker!.orderByClientId(o.client_order_id);
      const age = (ctx.now().getTime() - new Date(o.created_at).getTime()) / 60_000;
      if (!b) {
        if (age < 2) continue;
        await markOrder(ctx, o.client_order_id, "rejected", "the broker has no record of this order");
        await settle(ctx, o.lifecycle_id);
        continue;
      }
      if (!TERMINAL.includes(b.status) && ((o.side === "buy" && (age > STALE_BUY_MINUTES || kill !== "off")) || kill === "all")) {
        await ctx.broker!.cancel(b.id);
        b = (await ctx.broker!.orderByClientId(o.client_order_id)) ?? b;
      }
      await apply(ctx, o.client_order_id, b);
    } catch (e) {
      errors.push(`${o.client_order_id}: ${(e as Error).message}`);
    }
  }
  return { checked: open.length, errors };
}

async function placeEntry(ctx: Ctx, signal: Row): Promise<"executed" | "rejected" | "retry"> {
  // An order sent moments ago may have filled since; record that before comparing broker and ledger.
  await reconcile(ctx);
  const now = ctx.now();
  const m = await marketState(ctx);
  const { version, settings } = await activeConfig(ctx.db);
  const { account, positions } = await syncAccount(ctx);
  const mismatch = await checkLedger(ctx, positions);
  if (mismatch) {
    // Nothing is bought while they differ, but the idea is kept: a fill in flight clears on a later pass.
    await ctx.db.query("update trade_signals set decision_reason=$2 where id=$1", [signal.id, `waiting: broker and ledger differ (${mismatch})`]);
    return "retry";
  }
  const ticker = signal.ticker as string;
  const [asset, quote] = await Promise.all([ctx.broker!.asset(ticker), ctx.broker!.quote(ticker)]);
  const pending = await ctx.db.query("select ticker, (qty - filled_qty) * coalesce(limit_price, 0) as cost from orders where side='buy' and status <> all($1)", [TERMINAL]);
  const [active] = await ctx.db.query("select 1 from position_lifecycles where (ticker=$1 and status in ('pending_open','open','closing')) or (ticker=$1 and news_id=$2 and status <> 'cancelled')", [ticker, signal.news_id]);
  const [{ count }] = await ctx.db.query("select count(*)::int as count from position_lifecycles where entry_session=$1 and status <> 'cancelled'", [m.session!.date]);

  const deadline = exitDeadline(m.sessions, m.session!.date, settings.maxHoldingSessions, ctx.env.PILOT_END_DATE);
  // Sessions after today add a full day each; only the deadline day itself can be too short.
  const minutesToExit = (deadline.date === m.session!.date ? m.minutesToClose : m.minutesToClose + 390) - settings.exitLeadMinutes;

  const decision = evaluateEntry({
    now,
    config: settings,
    inPilotWindow: m.inPilotWindow,
    marketOpen: !!m.session,
    minutesToClose: m.minutesToClose,
    minutesToExit,
    armed: !!(await ctx.db.query("select 1 from system_state where key='armed' and value <> 'null'::jsonb"))[0],
    tradingEnabled: ctx.env.TRADING_ENABLED,
    killSwitch: (await killSwitch(ctx.db)) !== "off" || !!(await getState(ctx.db, "instruction_hold")),
    paperConfirmed: account.paper,
    ticker,
    asset,
    evidence: { newsId: signal.news_id, url: signal.url, status: signal.news_status, publishedAt: signal.published_at },
    confidence: weightedConfidence(Number(signal.confidence), Number(signal.score)),
    quote,
    account,
    positions,
    openBuyCost: pending.map((p) => ({ ticker: p.ticker, cost: Number(p.cost) })),
    hasActiveLifecycle: !!active,
    entriesToday: count,
  });

  const logCheck = (db: Db, lifecycleId: string | null) =>
    db.query("insert into risk_checks (signal_id, lifecycle_id, ticker, side, approved, checks, config_version, at) values ($1,$2,$3,'buy',$4,$5,$6,$7)", [
      signal.id, lifecycleId, ticker, decision.approved, JSON.stringify(decision.checks), version, now,
    ]);

  if (!decision.approved) {
    const transient = decision.checks.filter((c) => !c.ok).every((c) => ["quote_fresh", "spread", "position_cap", "cash_positive"].includes(c.name));
    // A quote that may improve keeps the signal alive until it expires.
    if (transient && decision.checks.some((c) => !c.ok && (c.name === "quote_fresh" || c.name === "spread"))) {
      await ctx.db.query("update trade_signals set decision_reason=$2 where id=$1", [signal.id, `waiting: ${decision.reason}`]);
      return "retry";
    }
    await logCheck(ctx.db, null);
    await ctx.db.query("update trade_signals set status='rejected', decision_reason=$2 where id=$1", [signal.id, decision.reason]);
    await audit(ctx.db, now, "risk", "entry_rejected", signal.id, decision.reason);
    return "rejected";
  }

  const lifecycleId = randomUUID();
  const intent: Intent = {
    clientOrderId: `al-${lifecycleId}-open`,
    lifecycleId,
    ticker,
    side: "buy",
    type: "limit",
    qty: decision.qty,
    limitPrice: decision.limitPrice,
    reason: signal.rationale,
  };
  // Decision, position and intent are durable before anything leaves the building.
  await ctx.db.tx(async (t) => {
    await t.query(
      `insert into position_lifecycles (id, ticker, signal_id, news_id, status, entry_session, exit_deadline_session, exit_deadline_at, created_at)
       values ($1,$2,$3,$4,'pending_open',$5,$6,$7,$8)`,
      [lifecycleId, ticker, signal.id, signal.news_id, m.session!.date, deadline.date, deadline.close_at, now],
    );
    await logCheck(t, lifecycleId);
    await saveIntent(t, now, intent);
    await t.query("update trade_signals set status='executed', decision_reason=$2 where id=$1", [signal.id, decision.reason]);
    await t.query("update news_items set status='linked' where id=$1", [signal.news_id]);
  });
  await send(ctx, intent);
  return "executed";
}

export async function executeSignals(ctx: Ctx): Promise<{ executed: number; rejected: number }> {
  const out = { executed: 0, rejected: 0 };
  const now = ctx.now();
  await ctx.db.query("update trade_signals set status='expired', decision_reason=coalesce(decision_reason,'expired before it could be executed') where status='pending' and expires_at <= $1", [now]);
  const m = await marketState(ctx);
  if (!m.session || !m.inPilotWindow) return out;

  const signals = await ctx.db.query(
    `select ts.*, n.url, n.published_at, n.status as news_status, s.score from trade_signals ts
     join news_items n on n.id = ts.news_id join sources s on s.id = n.source_id
     where ts.status='pending' order by (ts.action='SELL_EXISTING') desc, ts.confidence * (0.5 + s.score) desc limit $1`,
    [SIGNALS_PER_RUN],
  );
  for (const signal of signals) {
    if (signal.action === "SELL_EXISTING") {
      const rows = await ctx.db.query(
        "update position_lifecycles set exit_reason=$2 where ticker=$1 and status in ('open','closing') returning id",
        [signal.ticker, `news: ${signal.rationale} (${signal.url})`],
      );
      await ctx.db.query("update trade_signals set status=$2, decision_reason=$3 where id=$1", [
        signal.id, rows.length ? "executed" : "rejected", rows.length ? "exit requested on news" : "no open position",
      ]);
      out[rows.length ? "executed" : "rejected"]++;
      continue;
    }
    if (out.executed >= MAX_ENTRIES_PER_RUN) continue;
    const result = await placeEntry(ctx, signal);
    if (result !== "retry") out[result]++;
  }
  return out;
}

async function sell(ctx: Ctx, l: Row, qty: number, reason: string) {
  const [{ count }] = await ctx.db.query("select count(*)::int as count from orders where lifecycle_id=$1 and side='sell'", [l.id]);
  const intent: Intent = { clientOrderId: `al-${l.id}-x${count + 1}`, lifecycleId: l.id, ticker: l.ticker, side: "sell", type: "market", qty, reason };
  await ctx.db.tx(async (t) => {
    await saveIntent(t, ctx.now(), intent);
    await t.query("insert into risk_checks (signal_id, lifecycle_id, ticker, side, approved, checks, config_version, at) values (null,$1,$2,'sell',true,$3,$4,$5)", [
      l.id, l.ticker, JSON.stringify([{ name: "reduces_held_position", ok: true, detail: `sell ${qty}: ${reason}` }]), (await activeConfig(t)).version, ctx.now(),
    ]);
  });
  await send(ctx, intent);
}

/** Mandatory exits run on their own, with or without news, and regardless of the pilot dates. */
export async function runExits(ctx: Ctx): Promise<{ submitted: number; overdue: string[] }> {
  const now = ctx.now();
  const m = await marketState(ctx);
  const { settings } = await activeConfig(ctx.db);
  const lifecycles = await ctx.db.query("select * from position_lifecycles where status in ('pending_open','open','closing')");
  const overdue = lifecycles.filter((l) => now >= new Date(l.exit_deadline_at)).map((l) => l.ticker as string);
  const out = { submitted: 0, overdue };
  if (!m.session || (await killSwitch(ctx.db)) === "all") return out;

  let positions: Position[];
  let equity: number;
  try {
    const snapshot = await syncAccount(ctx);
    positions = snapshot.positions;
    equity = snapshot.account.equity;
  } catch (e) {
    throw new Error(`exits blocked, account unavailable: ${(e as Error).message}`);
  }

  for (const l of lifecycles) {
    if (l.status !== "open") continue;
    const held = positions.find((p) => p.ticker === l.ticker);
    const remaining = Math.min(l.bought_qty - l.sold_qty, held?.qty ?? 0);
    if (remaining <= 0) continue;

    // A stricter emailed holding period applies to positions already open.
    const current = exitDeadline(m.sessions, l.entry_session, settings.maxHoldingSessions, ctx.env.PILOT_END_DATE);
    const deadline = Math.min(new Date(current.close_at).getTime(), new Date(l.exit_deadline_at).getTime());
    let reason: string | null = l.exit_reason;
    if (settings.closeTickers.includes(l.ticker)) reason = "closed on an emailed instruction";
    else if (!reason && now.getTime() >= deadline - settings.exitLeadMinutes * 60_000) reason = "holding-period deadline";

    if (reason) {
      await ctx.db.query("update position_lifecycles set exit_reason=$2 where id=$1", [l.id, reason]);
      await sell(ctx, l, remaining, reason);
      out.submitted++;
      continue;
    }
    const excess = held ? excessShares(held, equity, settings.maxPositionPct) : 0;
    if (excess > 0) {
      await sell(ctx, l, Math.min(excess, remaining), `trim: holding exceeded ${settings.maxPositionPct}% of the portfolio`);
      out.submitted++;
    }
  }
  return out;
}
