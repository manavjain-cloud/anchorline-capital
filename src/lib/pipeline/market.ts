import { audit, getState, setState } from "@/lib/domain/audit";
import { currentSession, loadSessions, nyDate, nyTime, type Session } from "@/lib/domain/calendar";
import type { Account, Position } from "@/lib/domain/risk";
import type { Ctx } from "./context";

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** The broker's US market calendar is authoritative (holidays and early closes included). */
export async function syncCalendar(ctx: Ctx): Promise<void> {
  const today = nyDate(ctx.now());
  if ((await getState<string>(ctx.db, "calendar_synced")) === today) return;
  const days = await ctx.broker!.calendar(addDays(ctx.env.PILOT_START_DATE, -10), addDays(ctx.env.PILOT_END_DATE, 14));
  for (const d of days) {
    await ctx.db.query(
      "insert into market_sessions (date, open_at, close_at, fetched_at) values ($1,$2,$3,$4) on conflict (date) do update set open_at=$2, close_at=$3, fetched_at=$4",
      [d.date, nyTime(d.date, d.open), nyTime(d.date, d.close), ctx.now()],
    );
  }
  await setState(ctx.db, "calendar_synced", today);
}

export interface MarketState {
  sessions: Session[];
  session?: Session;
  inPilotWindow: boolean;
  minutesToClose: number;
  nextPilotSession?: Session;
}

export async function marketState(ctx: Ctx): Promise<MarketState> {
  const now = ctx.now();
  const sessions = await loadSessions(ctx.db, addDays(ctx.env.PILOT_START_DATE, -10), addDays(ctx.env.PILOT_END_DATE, 14));
  const session = currentSession(sessions, now);
  const inPilot = (d: string) => d >= ctx.env.PILOT_START_DATE && d <= ctx.env.PILOT_END_DATE;
  return {
    sessions,
    session,
    inPilotWindow: !!session && inPilot(session.date),
    minutesToClose: session ? (new Date(session.close_at).getTime() - now.getTime()) / 60_000 : 0,
    nextPilotSession: sessions.find((s) => inPilot(s.date) && new Date(s.close_at) > now),
  };
}

export interface Snapshot {
  account: Account & { paper: boolean };
  positions: Position[];
}

/** Reads the account, proves it is a paper account, stores a snapshot and checks the ledger against it. */
export async function syncAccount(ctx: Ctx): Promise<Snapshot> {
  const [account, positions] = await Promise.all([ctx.broker!.account(), ctx.broker!.positions()]);
  await setState(ctx.db, "paper_confirmed", account.paper);
  if (!account.paper) throw new Error("The broker account is not identifiably a paper account. No orders will be sent.");
  await ctx.db.query(
    "insert into portfolio_snapshots (at, equity, cash, buying_power, last_equity, positions) values ($1,$2,$3,$4,$5,$6)",
    [ctx.now(), account.equity, account.cash, account.buyingPower, account.lastEquity ?? null, JSON.stringify(positions)],
  );

  const [{ count }] = await ctx.db.query("select count(*)::int as count from position_lifecycles");
  const [first] = await ctx.db.query("select equity from portfolio_snapshots order by id limit 1");
  await setState(ctx.db, "starting_equity_warning", count === 0 && Math.abs(first.equity - 100_000) > 1 ? `Starting equity is $${first.equity}, not $100,000.` : null);
  return { account, positions };
}

/** Any difference between broker holdings and the ledger blocks new entries until it is explained. */
export async function checkLedger(ctx: Ctx, positions: Position[]): Promise<string | null> {
  const rows = await ctx.db.query(
    "select ticker, sum(bought_qty - sold_qty) as qty from position_lifecycles where status in ('pending_open','open','closing') group by ticker",
  );
  const ledger = new Map(rows.map((r) => [r.ticker as string, Number(r.qty)]));
  const tickers = new Set([...ledger.keys(), ...positions.map((p) => p.ticker)]);
  const differences = [...tickers]
    .map((t) => ({ t, broker: positions.find((p) => p.ticker === t)?.qty ?? 0, ledger: ledger.get(t) ?? 0 }))
    .filter((d) => d.broker !== d.ledger)
    .map((d) => `${d.t}: broker ${d.broker}, ledger ${d.ledger}`);
  const message = differences.length ? differences.join("; ") : null;
  if (message && message !== (await getState(ctx.db, "reconciliation_mismatch"))) await audit(ctx.db, ctx.now(), "system", "reconciliation_mismatch", undefined, message);
  await setState(ctx.db, "reconciliation_mismatch", message);
  return message;
}
