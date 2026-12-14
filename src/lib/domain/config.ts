import { z } from "zod";
import type { Db } from "@/lib/db/client";

/** Committee ceilings. No setting, email or environment variable can loosen these. */
export const HARD = { maxPositionPct: 10, maxHoldingSessions: 3 } as const;

export const configSchema = z.object({
  maxPositionPct: z.number().gt(0).max(HARD.maxPositionPct),
  targetPositionPct: z.number().gt(0).max(HARD.maxPositionPct),
  maxHoldingSessions: z.number().int().min(1).max(HARD.maxHoldingSessions),
  minConfidence: z.number().min(0.5).max(0.95),
  minCashReservePct: z.number().min(1).max(100),
  maxNewPositionsPerDay: z.number().int().min(0).max(20),
  maxQuoteAgeSeconds: z.number().int().min(5).max(900),
  maxSpreadPct: z.number().gt(0).max(5),
  minPriceUsd: z.number().min(1),
  maxNewsAgeHours: z.number().min(1).max(96),
  entryLimitBufferPct: z.number().min(0).max(1),
  exitLeadMinutes: z.number().int().min(30).max(360),
  noEntryBeforeCloseMinutes: z.number().int().min(10).max(240),
  reportLeadMinutes: z.number().int().min(15).max(240),
  maxAiCallsPerDay: z.number().int().min(0).max(2000),
  excludedTickers: z.array(z.string()).max(200),
  allowedTickers: z.array(z.string()).max(200),
  restrictions: z.array(z.string().max(300)).max(20),
  closeTickers: z.array(z.string()).max(200),
  pauseNewEntries: z.boolean(),
});

export type StrategyConfig = z.infer<typeof configSchema>;

/**
 * PROPOSED values. The brief does not specify them, so trading stays disarmed until
 * a person reviews them and arms the pilot (see docs/assumptions-and-open-questions.md).
 */
export const PROPOSED: StrategyConfig = {
  maxPositionPct: 10,
  targetPositionPct: 5,
  maxHoldingSessions: 2,
  minConfidence: 0.65,
  minCashReservePct: 10,
  maxNewPositionsPerDay: 10,
  maxQuoteAgeSeconds: 120,
  maxSpreadPct: 1,
  minPriceUsd: 5,
  maxNewsAgeHours: 24,
  entryLimitBufferPct: 0.3,
  exitLeadMinutes: 150,
  noEntryBeforeCloseMinutes: 30,
  reportLeadMinutes: 90,
  maxAiCallsPerDay: 100,
  excludedTickers: [],
  allowedTickers: [],
  restrictions: [],
  closeTickers: [],
  pauseNewEntries: false,
};

export async function activeConfig(db: Db): Promise<{ version: number; settings: StrategyConfig }> {
  const [row] = await db.query("select id, settings from config_versions order by id desc limit 1");
  if (row) return { version: row.id, settings: configSchema.parse(row.settings) };
  const [made] = await db.query(
    "insert into config_versions (settings, changed_by, reason, effective_at) values ($1,'system','proposed defaults',now()) returning id",
    [JSON.stringify(PROPOSED)],
  );
  return { version: made.id, settings: PROPOSED };
}

export async function saveConfig(
  db: Db,
  patch: Partial<StrategyConfig>,
  meta: { by: string; reason: string; emailId?: string; at: Date },
): Promise<number> {
  return db.tx(async (t) => {
    const current = await activeConfig(t);
    const next = configSchema.parse({ ...current.settings, ...patch });
    if (next.targetPositionPct > next.maxPositionPct) next.targetPositionPct = next.maxPositionPct;
    const [row] = await t.query(
      "insert into config_versions (settings, changed_by, email_id, reason, previous, effective_at) values ($1,$2,$3,$4,$5,$6) returning id",
      [JSON.stringify(next), meta.by, meta.emailId ?? null, meta.reason, JSON.stringify(current.settings), meta.at],
    );
    return row.id;
  });
}
