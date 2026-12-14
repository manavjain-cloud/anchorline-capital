import { HARD, type StrategyConfig } from "./config";

export interface Account { equity: number; cash: number; buyingPower: number; lastEquity?: number; status: string; blocked: boolean }
export interface Position { ticker: string; qty: number; marketValue: number; avgEntryPrice: number; currentPrice: number; unrealizedPl: number }
export interface Quote { ticker: string; bid: number; ask: number; at: Date }
export interface Asset { ticker: string; tradable: boolean; exchange: string; class: string }
export interface Check { name: string; ok: boolean; detail: string }

export interface EntryInput {
  now: Date;
  config: StrategyConfig;
  inPilotWindow: boolean;
  marketOpen: boolean;
  minutesToClose: number;
  /** Trading minutes left before this position would be forced out. */
  minutesToExit: number;
  armed: boolean;
  tradingEnabled: boolean;
  killSwitch: boolean;
  paperConfirmed: boolean;
  ticker: string;
  asset?: Asset;
  evidence?: { newsId: string; url: string; status: string; publishedAt: Date | null };
  confidence: number;
  quote?: Quote;
  account?: Account;
  positions: Position[];
  openBuyCost: { ticker: string; cost: number }[];
  hasActiveLifecycle: boolean;
  entriesToday: number;
}

export interface Decision { approved: boolean; checks: Check[]; qty: number; limitPrice: number; reason: string }

const MIN_HOLD_MINUTES = 60;
const EXCHANGES = ["NYSE", "NASDAQ", "ARCA", "AMEX", "BATS"];

/** The only place that grants permission to open a position. Any doubt means no. */
export function evaluateEntry(i: EntryInput): Decision {
  const c = i.config;
  const checks: Check[] = [];
  const check = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });

  check("pilot_window", i.inPilotWindow && i.marketOpen, i.marketOpen && i.inPilotWindow ? "within a pilot trading session" : "market closed or outside pilot window");
  check("entry_cutoff", i.minutesToClose >= c.noEntryBeforeCloseMinutes, `${Math.round(i.minutesToClose)} minutes to close`);
  check("holding_window", i.minutesToExit >= MIN_HOLD_MINUTES, i.minutesToExit >= MIN_HOLD_MINUTES ? "enough time to hold" : "the mandatory exit would follow almost at once");
  check("armed", i.armed && i.tradingEnabled, i.armed && i.tradingEnabled ? "pilot armed" : "pilot not armed or TRADING_ENABLED is false");
  check("kill_switch", !i.killSwitch, i.killSwitch ? "kill switch is on" : "off");
  check("new_entries_allowed", !c.pauseNewEntries, c.pauseNewEntries ? "new entries paused by an active condition" : "allowed");
  check("paper_account", i.paperConfirmed, i.paperConfirmed ? "paper endpoint confirmed" : "paper identity unconfirmed");

  const a = i.asset;
  check("asset_tradable", !!a && a.tradable && a.class === "us_equity" && EXCHANGES.includes(a.exchange), a ? `${a.exchange} ${a.class}` : "asset unknown");
  const excluded = c.excludedTickers.includes(i.ticker) || (c.allowedTickers.length > 0 && !c.allowedTickers.includes(i.ticker));
  check("symbol_eligible", !excluded, excluded ? "excluded by an active condition" : "eligible");

  const e = i.evidence;
  const ageHours = e?.publishedAt ? (i.now.getTime() - new Date(e.publishedAt).getTime()) / 36e5 : Infinity;
  check(
    "news_evidence",
    !!e && e.url.startsWith("https://") && ["validated", "analysed", "linked"].includes(e.status) && ageHours <= c.maxNewsAgeHours && ageHours >= -0.25,
    e ? `news ${e.newsId}, ${Number.isFinite(ageHours) ? `${ageHours.toFixed(1)}h old` : "no publication time"}` : "no linked news event",
  );
  check("confidence", i.confidence >= c.minConfidence, `${i.confidence.toFixed(2)} vs minimum ${c.minConfidence}`);

  const q = i.quote;
  const quoteAge = q ? (i.now.getTime() - q.at.getTime()) / 1000 : Infinity;
  check("quote_fresh", !!q && q.ask > 0 && quoteAge <= c.maxQuoteAgeSeconds, q ? `${Math.round(quoteAge)}s old` : "no quote");
  const spread = q && q.bid > 0 && q.ask >= q.bid ? ((q.ask - q.bid) / q.ask) * 100 : Infinity;
  check("spread", spread <= c.maxSpreadPct, Number.isFinite(spread) ? `${spread.toFixed(2)}%` : "no two-sided quote");
  check("min_price", !!q && q.ask >= c.minPriceUsd, q ? `$${q.ask}` : "no price");

  const acct = i.account;
  const accountOk = !!acct && acct.status === "ACTIVE" && !acct.blocked && acct.equity > 0 && Number.isFinite(acct.cash);
  check("account_reconciled", accountOk, accountOk ? "fresh account state" : "account state unavailable or restricted");
  check(
    "no_duplicate",
    !i.hasActiveLifecycle && !i.positions.some((p) => p.ticker === i.ticker) && !i.openBuyCost.some((o) => o.ticker === i.ticker),
    "requires no open position, order or lifecycle for this symbol",
  );
  check("daily_entry_limit", i.entriesToday < c.maxNewPositionsPerDay, `${i.entriesToday}/${c.maxNewPositionsPerDay} today`);

  let qty = 0;
  let limitPrice = 0;
  if (q && q.ask > 0 && accountOk) {
    limitPrice = Math.ceil(q.ask * (1 + c.entryLimitBufferPct / 100) * 100) / 100;
    const cap = Math.min(c.maxPositionPct, HARD.maxPositionPct) / 100;
    const held = i.positions.filter((p) => p.ticker === i.ticker).reduce((s, p) => s + p.marketValue, 0);
    const pending = i.openBuyCost.reduce((s, o) => s + o.cost, 0);
    const reserve = (acct.equity * c.minCashReservePct) / 100;
    const budget = Math.min(
      (acct.equity * Math.min(c.targetPositionPct, c.maxPositionPct)) / 100,
      acct.equity * cap - held,
      acct.cash - pending - reserve, // cash only, never margin
    );
    qty = Math.max(0, Math.floor(budget / limitPrice));
    const cost = qty * limitPrice;
    check("position_cap", qty > 0 && held + cost <= acct.equity * cap + 1e-9, `${((100 * (held + cost)) / acct.equity).toFixed(2)}% of equity`);
    const after = acct.cash - pending - cost;
    check("cash_positive", qty > 0 && after > 0, `estimated cash after order $${after.toFixed(2)}`);
  } else {
    check("position_cap", false, "cannot size without quote and account");
    check("cash_positive", false, "cannot estimate cash");
  }

  const failed = checks.filter((x) => !x.ok);
  return {
    approved: failed.length === 0,
    checks,
    qty: failed.length ? 0 : qty,
    limitPrice,
    reason: failed.length ? failed.map((f) => `${f.name}: ${f.detail}`).join("; ") : "all risk checks passed",
  };
}

/** Shares to sell if price drift pushed a holding above the committee ceiling. */
export function excessShares(p: Position, equity: number, maxPct: number): number {
  const cap = (equity * Math.min(maxPct, HARD.maxPositionPct)) / 100;
  if (equity <= 0 || p.marketValue <= cap || p.currentPrice <= 0) return 0;
  return Math.min(p.qty, Math.ceil((p.marketValue - cap) / p.currentPrice));
}
