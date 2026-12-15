import { getDb, type Db } from "@/lib/db/client";
import { getState } from "@/lib/domain/audit";
import { loadEnv, type Env } from "@/lib/env";
import { alpacaBroker } from "@/lib/providers/alpaca";
import { geminiAnalyst } from "@/lib/providers/gemini";
import { gmail } from "@/lib/providers/mail";
import { MockAnalyst, MockBroker, MockMail, MockNews } from "@/lib/providers/mock";
import { publicNews } from "@/lib/providers/sources";
import type { Analyst, Broker, Mail, NewsProvider } from "@/lib/providers/types";

export interface Ctx {
  db: Db;
  env: Env;
  now: () => Date;
  /** A missing provider means "setup required"; the steps that need it are skipped and reported. */
  broker?: Broker;
  analyst?: Analyst;
  news?: NewsProvider;
  mail?: Mail;
  problems: string[];
}

export type KillSwitch = "off" | "entries" | "all";

export const killSwitch = async (db: Db): Promise<KillSwitch> => (await getState<KillSwitch>(db, "kill_switch")) ?? "off";

export async function createContext(source: Record<string, string | undefined> = process.env): Promise<Ctx> {
  const env = loadEnv(source);
  const db = await getDb();
  const now = () => new Date();
  const ctx: Ctx = { db, env, now, problems: [] };
  if (env.DEMO_MODE) {
    Object.assign(ctx, { broker: new MockBroker(now), analyst: new MockAnalyst(), news: new MockNews(), mail: new MockMail() });
    return ctx;
  }
  const build = <T>(label: string, make: () => T): T | undefined => {
    try {
      return make();
    } catch (e) {
      ctx.problems.push(`${label}: ${(e as Error).message}`);
      return undefined;
    }
  };
  ctx.broker = build("alpaca", () => alpacaBroker(env.ALPACA_API_KEY_ID, env.ALPACA_API_SECRET_KEY, env.ALPACA_TRADING_BASE_URL));
  ctx.analyst = build("gemini", () => geminiAnalyst(env.GEMINI_API_KEY, env.GEMINI_MODEL));
  ctx.news = build("news", () => publicNews(env.SEC_CONTACT_EMAIL));
  ctx.mail = build("mail", () => gmail(env.GMAIL_ADDRESS, env.GMAIL_APP_PASSWORD, env.AUTHORIZED_RULE_CHANGE_FROM));
  return ctx;
}
