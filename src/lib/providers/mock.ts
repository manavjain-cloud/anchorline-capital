/**
 * MOCK ADAPTERS for tests and DEMO_MODE only. Everything here is synthetic and the
 * UI labels it as such. Nothing in this file talks to a real service.
 */
import { nyDate } from "@/lib/domain/calendar";
import type { Position, Quote } from "@/lib/domain/risk";
import type { Analyst, Broker, BrokerOrder, FeedItem, InboundMail, Mail, NewsProvider, OrderRequest } from "./types";
import { SOURCES } from "./sources";

export class MockBroker implements Broker {
  cash = 100_000;
  prices = new Map<string, number>([["DEMOA", 50], ["DEMOB", 120], ["DEMOC", 20]]);
  held = new Map<string, { qty: number; cost: number }>();
  orders = new Map<string, BrokerOrder & { request: OrderRequest }>();
  holidays = new Set<string>(["2026-12-25", "2027-01-01"]);
  fillRatio = 1;
  failSubmit: "none" | "lost" | "accepted-then-error" = "none";
  isPaper = true;
  constructor(private clock: () => Date) {}

  private value() {
    let v = this.cash;
    for (const [t, p] of this.held) v += p.qty * this.prices.get(t)!;
    return v;
  }
  async account() {
    return { equity: this.value(), cash: this.cash, buyingPower: this.cash, lastEquity: 100_000, status: "ACTIVE", blocked: false, paper: this.isPaper };
  }
  async positions(): Promise<Position[]> {
    return [...this.held].map(([ticker, p]) => {
      const price = this.prices.get(ticker)!;
      return { ticker, qty: p.qty, marketValue: p.qty * price, avgEntryPrice: p.cost / p.qty, currentPrice: price, unrealizedPl: p.qty * price - p.cost };
    });
  }
  async asset(ticker: string) {
    return this.prices.has(ticker) ? { ticker, tradable: true, exchange: "NYSE", class: "us_equity" } : undefined;
  }
  async quote(ticker: string): Promise<Quote | undefined> {
    const p = this.prices.get(ticker);
    return p === undefined ? undefined : { ticker, bid: p - 0.01, ask: p + 0.01, at: this.clock() };
  }
  async calendar(start: string, end: string) {
    const days: { date: string; open: string; close: string }[] = [];
    for (let d = new Date(`${start}T12:00:00Z`); nyDate(d) <= end; d = new Date(d.getTime() + 864e5)) {
      const date = nyDate(d);
      if (d.getUTCDay() % 6 !== 0 && !this.holidays.has(date)) days.push({ date, open: "09:30", close: "16:00" });
    }
    return days;
  }
  async submit(o: OrderRequest): Promise<BrokerOrder> {
    if (this.failSubmit === "lost") throw new Error("network error");
    if (this.orders.has(o.clientOrderId)) throw new Error("client_order_id must be unique");
    const price = o.side === "buy" ? this.prices.get(o.ticker)! + 0.01 : this.prices.get(o.ticker)! - 0.01;
    const filled = Math.floor(o.qty * this.fillRatio);
    const order = {
      id: `mock-${this.orders.size + 1}`,
      clientOrderId: o.clientOrderId,
      status: filled === o.qty ? "filled" : filled > 0 ? "partially_filled" : "new",
      filledQty: filled,
      filledAvgPrice: filled ? price : null,
      request: o,
    };
    this.apply(o, filled, price);
    this.orders.set(o.clientOrderId, order);
    if (this.failSubmit === "accepted-then-error") throw new Error("timeout after send");
    return { ...order };
  }
  private apply(o: OrderRequest, qty: number, price: number) {
    if (!qty) return;
    const p = this.held.get(o.ticker) ?? { qty: 0, cost: 0 };
    if (o.side === "buy") {
      this.cash -= qty * price;
      this.held.set(o.ticker, { qty: p.qty + qty, cost: p.cost + qty * price });
    } else {
      if (qty > p.qty) throw new Error("mock broker does not allow short selling");
      this.cash += qty * price;
      const left = p.qty - qty;
      if (left) this.held.set(o.ticker, { qty: left, cost: (p.cost / p.qty) * left });
      else this.held.delete(o.ticker);
    }
  }
  async orderByClientId(id: string) {
    const o = this.orders.get(id);
    return o ? { ...o } : null;
  }
  async cancel(brokerId: string) {
    for (const o of this.orders.values()) if (o.id === brokerId && o.status !== "filled") o.status = "canceled";
  }
}

export class MockAnalyst implements Analyst {
  model = "mock-analyst";
  calls: string[] = [];
  constructor(public reply: (system: string, user: string) => unknown = defaultReply) {}
  async generate(system: string, user: string) {
    this.calls.push(user);
    const r = this.reply(system, user);
    return { text: typeof r === "string" ? r : JSON.stringify(r), inputTokens: 100, outputTokens: 50 };
  }
}

export function analysisReply(ticker: string, over: Record<string, unknown> = {}) {
  return {
    event_type: "earnings",
    event_summary: "Demo filing reports higher revenue.",
    affected_companies: ["Demo company"],
    ticker_candidates: [ticker],
    sentiment: "positive",
    potential_impact: "medium",
    confidence_score: 0.82,
    time_sensitivity: "intraday",
    evidence_ids: ["E1"],
    risk_factors: ["synthetic demo data"],
    violates_restriction: false,
    proposed_action: "BUY",
    proposed_rationale: "MOCK rationale: the demo filing states revenue rose.",
    no_trade_reason: "",
    ...over,
  };
}

function defaultReply(_system: string, user: string) {
  return analysisReply(user.match(/"ticker":\s*"([A-Z.]+)"/)?.[1] ?? "DEMOA");
}

export class MockNews implements NewsProvider {
  sources = SOURCES;
  items: FeedItem[] = [];
  companies = new Map<string, { ticker: string; issuer: string }>([
    ["0000000001", { ticker: "DEMOA", issuer: "Demo Alpha Inc (MOCK)" }],
    ["0000000002", { ticker: "DEMOB", issuer: "Demo Beta Inc (MOCK)" }],
    ["0000000003", { ticker: "DEMOC", issuer: "Demo Gamma Inc (MOCK)" }],
  ]);
  add(n: number, publishedAt: Date, sourceId = "sec-8k-results") {
    const cik = String(n).padStart(10, "0");
    const id = `0000000000-26-${String(this.items.length + 1).padStart(6, "0")}`;
    this.items.push({ sourceId, externalId: id, url: `https://www.sec.gov/Archives/mock/${id}`, title: `8-K - Demo ${n} (${cik}) MOCK`, summary: "Item 2.02 mock filing", publisher: "MOCK SEC", publishedAt, cik });
  }
  async list(ids: string[]) {
    return this.items.filter((i) => ids.includes(i.sourceId));
  }
  async document(item: FeedItem) {
    return { url: item.url, text: `MOCK DOCUMENT ${item.externalId}. Revenue increased.` };
  }
  async tickerFor(cik: string) {
    return this.companies.get(cik) ?? null;
  }
}

export class MockMail implements Mail {
  address = "demo-mailbox@example.test";
  sent: { to: string; subject: string; text: string; html: string; key: string }[] = [];
  inbox: InboundMail[] = [];
  failSend = false;
  async send(msg: { to: string; subject: string; text: string; html: string; key: string }) {
    if (this.failSend) throw new Error("mock send failure");
    this.sent.push(msg);
    return { id: `mock-mail-${this.sent.length}` };
  }
  async fetchSince(since: Date) {
    return this.inbox.filter((m) => m.receivedAt >= since);
  }
}
