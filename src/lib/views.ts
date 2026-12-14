/**
 * Data access for role-restricted views. The family view takes the signed-in user,
 * never a family id from the request, so one family cannot ask for another's data.
 */
import type { User } from "@/lib/auth/core";
import type { Db } from "@/lib/db/client";
import { validateAllocations, type Allocation } from "@/lib/domain/allocation";
import { PILOT_CAPITAL, portfolio } from "@/lib/pipeline/metrics";

export async function allocations(db: Db): Promise<Allocation[]> {
  const rows = await db.query("select f.id, f.name, a.share_pct from families f join family_allocations a on a.family_id = f.id order by f.id");
  return rows.map((r) => ({ familyId: r.id, name: r.name, sharePct: Number(r.share_pct) }));
}

export async function familyView(db: Db, user: User) {
  if (user.role !== "family" || !user.familyId) throw new Error("forbidden");
  const all = await allocations(db);
  const valid = validateAllocations(all);
  if (!valid.ok) return { ready: false as const };
  const mine = all.find((a) => a.familyId === user.familyId)!;
  const p = await portfolio(db);
  const f = mine.sharePct / 100;
  const scale = (n: number | null) => (n === null ? null : n * f);
  const history = await db.query(
    `select distinct on (day) to_char(at at time zone 'America/New_York','YYYY-MM-DD') as day, equity
     from portfolio_snapshots order by day, at desc`,
  );
  return {
    ready: true as const,
    name: mine.name,
    sharePct: mine.sharePct,
    at: p.at,
    startingValue: PILOT_CAPITAL * f,
    value: scale(p.equity),
    cash: scale(p.cash),
    realised: scale(p.realised),
    unrealised: scale(p.unrealised),
    returnPct: p.totalReturnPct,
    holdings: p.positions.map((x) => ({ ticker: x.ticker, value: x.marketValue * f })),
    history: history.map((h) => ({ day: h.day as string, value: Number(h.equity) * f })),
  };
}
