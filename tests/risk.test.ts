import { describe, expect, it } from "vitest";
import { exitDeadline, nyTime } from "@/lib/domain/calendar";
import { configSchema, PROPOSED } from "@/lib/domain/config";
import { evaluateEntry, excessShares, type EntryInput } from "@/lib/domain/risk";
import { sourceScore } from "@/lib/domain/scoring";
import { assertPaperUrl, loadEnv } from "@/lib/env";
import { alpacaBroker } from "@/lib/providers/alpaca";

const now = nyTime("2026-12-15", "10:00");
const base = (over: Partial<EntryInput> = {}): EntryInput => ({
  now,
  config: PROPOSED,
  inPilotWindow: true,
  marketOpen: true,
  minutesToClose: 360,
  minutesToExit: 600,
  armed: true,
  tradingEnabled: true,
  killSwitch: false,
  paperConfirmed: true,
  ticker: "DEMOA",
  asset: { ticker: "DEMOA", tradable: true, exchange: "NYSE", class: "us_equity" },
  evidence: { newsId: "n1", url: "https://www.sec.gov/x", status: "analysed", publishedAt: new Date(now.getTime() - 36e5) },
  confidence: 0.8,
  quote: { ticker: "DEMOA", bid: 49.99, ask: 50.01, at: now },
  account: { equity: 100_000, cash: 100_000, buyingPower: 200_000, status: "ACTIVE", blocked: false },
  positions: [],
  openBuyCost: [],
  hasActiveLifecycle: false,
  entriesToday: 0,
  ...over,
});
const failed = (over: Partial<EntryInput>) => evaluateEntry(base(over)).checks.filter((c) => !c.ok).map((c) => c.name);

describe("check 04/07/08: deterministic risk gate", () => {
  it("approves a clean, evidence-backed entry inside the size limit", () => {
    const d = evaluateEntry(base());
    expect(d.approved).toBe(true);
    expect(d.qty * d.limitPrice).toBeLessThanOrEqual(5_000);
  });
  it("never exceeds 10% per stock, even if configuration asks for more", () => {
    const d = evaluateEntry(base({ config: { ...PROPOSED, targetPositionPct: 50, maxPositionPct: 50 } }));
    expect(d.qty * d.limitPrice).toBeLessThanOrEqual(10_000);
    expect(() => configSchema.parse({ ...PROPOSED, maxPositionPct: 10.5 })).toThrow();
    expect(() => configSchema.parse({ ...PROPOSED, maxHoldingSessions: 4 })).toThrow();
  });
  it("uses cash only, keeps the reserve, and never borrows", () => {
    const poor = { equity: 100_000, cash: 10_020, buyingPower: 400_000, status: "ACTIVE", blocked: false };
    expect(failed({ account: poor })).toContain("cash_positive");
    expect(failed({ openBuyCost: [{ ticker: "DEMOB", cost: 100_000 }] })).toContain("cash_positive");
  });
  it.each([
    ["news_evidence", { evidence: undefined }],
    ["news_evidence", { evidence: { newsId: "n", url: "https://x", status: "rejected", publishedAt: now } }],
    ["quote_fresh", { quote: { ticker: "DEMOA", bid: 49, ask: 49.1, at: new Date(now.getTime() - 600_000) } }],
    ["no_duplicate", { hasActiveLifecycle: true }],
    ["holding_window", { minutesToExit: 20 }],
    ["kill_switch", { killSwitch: true }],
    ["armed", { armed: false }],
    ["armed", { tradingEnabled: false }],
    ["pilot_window", { inPilotWindow: false }],
    ["paper_account", { paperConfirmed: false }],
    ["account_reconciled", { account: undefined }],
    ["confidence", { confidence: 0.4 }],
  ] as [string, Partial<EntryInput>][])("fails closed on %s", (name, over) => {
    const d = evaluateEntry(base(over));
    expect(d.approved).toBe(false);
    expect(d.qty).toBe(0);
    expect(failed(over)).toContain(name);
  });
  it("trims a holding that drifted over the ceiling", () => {
    expect(excessShares({ ticker: "A", qty: 200, marketValue: 12_000, avgEntryPrice: 50, currentPrice: 60, unrealizedPl: 0 }, 100_000, 10)).toBe(34);
  });
});

describe("check 07: paper only", () => {
  it("rejects the live endpoint and any other host", () => {
    for (const url of ["https://api.alpaca.markets", "http://paper-api.alpaca.markets", "https://paper-api.alpaca.markets.evil.test"]) {
      expect(() => assertPaperUrl(url)).toThrow();
      expect(() => loadEnv({ ALPACA_TRADING_BASE_URL: url })).toThrow();
      expect(() => alpacaBroker("k", "s", url)).toThrow();
    }
  });
  it("defaults to demo mode with trading disabled", () => {
    const env = loadEnv({});
    expect(env.DEMO_MODE).toBe(true);
    expect(env.TRADING_ENABLED).toBe(false);
  });
});

describe("check 02: market calendar", () => {
  const sessions = ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21"].map((date) => ({
    date,
    open_at: nyTime(date, "09:30"),
    close_at: nyTime(date, "16:00"),
  }));
  it("counts the entry session as day 1 and skips the weekend", () => {
    expect(exitDeadline(sessions, "2026-12-15", 3, "2026-12-31").date).toBe("2026-12-17");
    expect(exitDeadline(sessions, "2026-12-18", 2, "2026-12-31").date).toBe("2026-12-21");
  });
  it("does not carry a position past the pilot window", () => {
    expect(exitDeadline(sessions, "2026-12-17", 3, "2026-12-18").date).toBe("2026-12-18");
  });
  it("converts New York time across daylight saving", () => {
    expect(nyTime("2026-12-15", "09:30").toISOString()).toBe("2026-12-15T14:30:00.000Z");
    expect(nyTime("2026-07-15", "09:30").toISOString()).toBe("2026-07-15T13:30:00.000Z");
  });
});

describe("check 05: source score", () => {
  it("starts neutral and moves gently", () => {
    expect(sourceScore(0, 0)).toBe(0.5);
    expect(sourceScore(0, 1)).toBeCloseTo(0.417, 2);
    expect(sourceScore(8, 10)).toBeGreaterThan(0.6);
  });
});
