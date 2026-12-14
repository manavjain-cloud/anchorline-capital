import { createPglite, migrate, type Db } from "@/lib/db/client";
import { setState } from "@/lib/domain/audit";
import { nyTime } from "@/lib/domain/calendar";
import { loadEnv } from "@/lib/env";
import type { Ctx } from "@/lib/pipeline/context";
import { analysisReply, MockAnalyst, MockBroker, MockMail, MockNews } from "@/lib/providers/mock";

export interface Harness extends Ctx {
  db: Db;
  broker: MockBroker;
  analyst: MockAnalyst;
  news: MockNews;
  mail: MockMail;
  at: (date: string, hhmm: string) => Date;
}

export async function harness(options: { armed?: boolean; env?: Record<string, string> } = {}): Promise<Harness> {
  const db = await createPglite();
  await migrate(db);
  let current = nyTime("2026-12-15", "10:00");
  const now = () => current;
  const broker = new MockBroker(now);
  const h = {
    db,
    env: loadEnv({ TRADING_ENABLED: "true", DEMO_MODE: "true", ...options.env }),
    now,
    broker,
    analyst: new MockAnalyst(),
    news: new MockNews(),
    mail: new MockMail(),
    problems: [],
    at: (date: string, hhmm: string) => (current = nyTime(date, hhmm)),
  } as Harness;
  if (options.armed !== false) await setState(db, "armed", { at: "test" });
  return h;
}

export { analysisReply };

export const all = (h: Harness, table: string) => h.db.query(`select * from ${table}`);
