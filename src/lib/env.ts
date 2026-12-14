import { z } from "zod";

export const PAPER_TRADING_URL = "https://paper-api.alpaca.markets";
export const DATA_URL = "https://data.alpaca.markets";

const flag = (dflt: "true" | "false") => z.enum(["true", "false"]).default(dflt).transform((v) => v === "true");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const schema = z.object({
  APP_URL: z.string().default("http://localhost:3000"),
  DATABASE_URL: z.string().default(""),
  GEMINI_API_KEY: z.string().default(""),
  GEMINI_MODEL: z.string().default(""),
  ALPACA_API_KEY_ID: z.string().default(""),
  ALPACA_API_SECRET_KEY: z.string().default(""),
  ALPACA_TRADING_BASE_URL: z.string().default(PAPER_TRADING_URL),
  ALPACA_DATA_BASE_URL: z.string().default(DATA_URL),
  PILOT_START_DATE: date.default("2026-12-14"),
  PILOT_END_DATE: date.default("2026-12-18"),
  DISPLAY_TIMEZONE: z.string().default("Asia/Kolkata"),
  REPORT_TO: z.email().default("squad_1@pg27.mesaschool.co"),
  AUTHORIZED_RULE_CHANGE_FROM: z.email().default("squad_1@pg27.mesaschool.co"),
  GMAIL_ADDRESS: z.string().default(""),
  GMAIL_APP_PASSWORD: z.string().default(""),
  SEC_CONTACT_EMAIL: z.string().default(""),
  CRON_SHARED_SECRET: z.string().default(""),
  TRADING_ENABLED: flag("false"),
  DEMO_MODE: flag("true"),
});

export type Env = z.infer<typeof schema>;

/** Only the paper host is ever acceptable. There is deliberately no live-mode switch. */
export function assertPaperUrl(url: string): void {
  if (url.replace(/\/+$/, "") !== PAPER_TRADING_URL) {
    throw new Error("Refusing to start: the Alpaca trading URL is not the paper-trading endpoint.");
  }
}

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== ""));
  const env = schema.parse(cleaned);
  assertPaperUrl(env.ALPACA_TRADING_BASE_URL);
  if (env.ALPACA_DATA_BASE_URL.replace(/\/+$/, "") !== DATA_URL) throw new Error("Unexpected Alpaca data URL.");
  return env;
}
