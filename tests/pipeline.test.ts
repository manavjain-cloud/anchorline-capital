import { describe, expect, it } from "vitest";
import { ingest } from "@/lib/pipeline/ingest";
import { validateAnalysis, type Packet } from "@/lib/pipeline/analyze";
import { killSwitch } from "@/lib/pipeline/context";
import { tick } from "@/lib/pipeline/tick";
import { setState } from "@/lib/domain/audit";
import { nyTime } from "@/lib/domain/calendar";
import { mapTickers, parseSec8k, pickDocument } from "@/lib/providers/sources";
import { all, analysisReply, harness, type Harness } from "./helpers";

async function open(h: Harness, company = 1) {
  h.news.add(company, new Date(h.now().getTime() - 30 * 60_000));
  return tick(h);
}

describe("checks 01/04: unattended end-to-end flow", () => {
  it("goes from a filing to a filled paper order with a linked reason", async () => {
    const h = await harness();
    const r = await open(h);
    expect(r.errors).toEqual([]);
    const [l] = await all(h, "position_lifecycles");
    expect(l.status).toBe("open");
    const [o] = await all(h, "orders");
    expect(o.status).toBe("filled");
    expect(o.broker_order_id).toBeTruthy();
    const [n] = await all(h, "news_items");
    expect(n.status).toBe("linked");
    expect(n.url).toContain("https://www.sec.gov/");
    expect(await all(h, "risk_checks")).toHaveLength(1);
    expect((await all(h, "fills"))[0].qty).toBe(o.qty);
  });

  it("does not duplicate work or orders on repeated ticks", async () => {
    const h = await harness();
    await open(h);
    await tick(h);
    await tick(h);
    expect(h.broker.orders.size).toBe(1);
    expect(h.analyst.calls).toHaveLength(1);
    expect(await all(h, "news_items")).toHaveLength(1);
  });

  it("refuses to overlap a running tick", async () => {
    const h = await harness();
    await h.db.query("insert into job_leases values ('tick','other',$1)", [new Date(h.now().getTime() + 60_000)]);
    expect((await tick(h)).status).toBe("busy");
  });

  it("records a missed-run gap instead of hiding it", async () => {
    const h = await harness();
    h.at("2026-12-15", "10:00");
    await tick(h);
    h.at("2026-12-15", "11:30");
    const r = await tick(h);
    expect(r.status).toBe("degraded");
    expect(r.errors.join()).toContain("no run for 90 minutes");
  });
});

describe("check 02: pilot window", () => {
  it("places no entry outside the window", async () => {
    const h = await harness();
    h.at("2026-12-21", "10:00");
    await open(h);
    expect(h.broker.orders.size).toBe(0);
  });
  it("places no entry while disarmed, and says why", async () => {
    const h = await harness({ armed: false });
    await open(h);
    expect(h.broker.orders.size).toBe(0);
    expect((await all(h, "trade_signals"))[0].decision_reason).toContain("armed");
  });
});

describe("check 04: no trade is manufactured", () => {
  it("refuses a buy that the deadline would force straight back out", async () => {
    const h = await harness();
    h.at("2026-12-18", "14:00");
    await open(h);
    expect(h.broker.orders.size).toBe(0);
    expect((await all(h, "trade_signals"))[0].decision_reason).toContain("holding_window");
  });
});

describe("check 03: inputs keep their provenance", () => {
  it("stores url, timestamps and hash, and rejects stale or ambiguous items", async () => {
    const h = await harness();
    h.news.add(1, new Date(h.now().getTime() - 36e5));
    h.news.add(2, new Date(h.now().getTime() - 80 * 36e5));
    h.news.add(99, h.now());
    await ingest(h);
    await ingest(h);
    const rows = await h.db.query("select * from news_items order by published_at");
    expect(rows.map((r) => r.status)).toEqual(["rejected", "validated", "rejected"]);
    for (const r of rows) expect(r.url && r.retrieved_at && r.content_hash).toBeTruthy();
    expect(rows[0].reason).toContain("stale");
    expect(rows[2].reason).toContain("more than one ticker");
  });
  it("parses an EDGAR feed entry and picks the news exhibit", () => {
    const xml = `<entry><title>8-K - Acme Corp (0000000001) (Filer)</title><link rel="alternate" href="https://www.sec.gov/Archives/x-index.htm"/>
      <summary type="html">&lt;b&gt;AccNo:&lt;/b&gt; 0000000001-26-000001 Item 2.02: Results</summary><updated>2026-12-15T09:00:00-05:00</updated><id>urn:accession-number=0000000001-26-000001</id></entry>`;
    expect(parseSec8k(xml)[0]).toMatchObject({ sourceId: "sec-8k-results", cik: "0000000001", externalId: "0000000001-26-000001" });
    const index = `<tr><td>1</td><td><a href="/ix?doc=/Archives/a/main.htm">main.htm</a></td><td>8-K</td></tr><tr><td>2</td><td><a href="/Archives/a/ex991.htm">ex991.htm</a></td><td>EX-99.1</td></tr>`;
    expect(pickDocument(index)).toBe("/Archives/a/ex991.htm");
    const map = mapTickers([[1, "A", "AAA", "NYSE"], [2, "B", "BBB", "Nasdaq"], [2, "B", "BBC", "Nasdaq"], [3, "C", "CCC", "OTC"]]);
    expect(map("0000000001")?.ticker).toBe("AAA");
    expect(map("0000000002")).toBeNull();
    expect(map("0000000003")).toBeNull();
  });
});

describe("checks 03/08: the model cannot invent or decide", () => {
  const packet = { ticker: "DEMOA", untrusted_evidence: [{ id: "E1", url: "https://www.sec.gov/a" }] } as unknown as Packet;
  const bad = (o: Record<string, unknown>) => validateAnalysis(JSON.stringify(analysisReply("DEMOA", o)), packet);
  it("rejects malformed, unknown ticker, unsupported evidence and invented links", () => {
    expect(validateAnalysis("not json", packet).ok).toBe(false);
    expect(bad({ ticker_candidates: ["TSLA"] }).ok).toBe(false);
    expect(bad({ evidence_ids: ["E9"] }).ok).toBe(false);
    expect(bad({ proposed_rationale: "see https://made.up/story for detail" }).ok).toBe(false);
    expect(bad({ confidence_score: 7 }).ok).toBe(false);
    expect(bad({}).ok).toBe(true);
  });
  it("records a no-trade decision with its reason", async () => {
    const h = await harness();
    h.analyst.reply = () => analysisReply("DEMOA", { proposed_action: "NO_TRADE", no_trade_reason: "routine filing" });
    await open(h);
    expect((await all(h, "trade_signals"))[0]).toMatchObject({ status: "no_trade", decision_reason: "routine filing" });
    expect(h.broker.orders.size).toBe(0);
  });
  it("blocks a proposal that breaches an emailed restriction", async () => {
    const h = await harness();
    h.analyst.reply = () => analysisReply("DEMOA", { violates_restriction: true });
    await open(h);
    expect(h.broker.orders.size).toBe(0);
  });
});

describe("check 01: an AI outage is visible", () => {
  it("marks the run degraded and keeps the item queued", async () => {
    const h = await harness();
    h.analyst.reply = () => {
      throw new Error("503 high demand");
    };
    const r = await open(h);
    expect(r.status).toBe("degraded");
    expect(r.errors.join()).toContain("high demand");
    expect((await all(h, "news_items"))[0].status).toBe("validated");
  });
});

describe("check 07: broker failures fail closed", () => {
  it("never resends after an ambiguous error", async () => {
    const h = await harness();
    h.broker.failSubmit = "accepted-then-error";
    await open(h);
    await tick(h);
    expect(h.broker.orders.size).toBe(1);
    expect((await all(h, "position_lifecycles"))[0].status).toBe("open");
  });
  it("cancels the position when the broker never received the order", async () => {
    const h = await harness();
    h.broker.failSubmit = "lost";
    await open(h);
    expect((await all(h, "orders"))[0].status).toBe("rejected");
    expect((await all(h, "position_lifecycles"))[0].status).toBe("cancelled");
  });
  it("records partial fills and cancels the stale remainder", async () => {
    const h = await harness();
    h.broker.fillRatio = 0.5;
    await open(h);
    h.at("2026-12-15", "10:15");
    await tick(h);
    const [o] = await all(h, "orders");
    expect(o.status).toBe("canceled");
    const [l] = await all(h, "position_lifecycles");
    expect(l.status).toBe("open");
    expect(l.bought_qty).toBe(o.filled_qty);
  });
  it("sends nothing to a non-paper account", async () => {
    const h = await harness();
    h.broker.isPaper = false;
    const r = await open(h);
    expect(h.broker.orders.size).toBe(0);
    expect(r.errors.join()).toContain("paper");
  });
  it("blocks new entries when broker and ledger disagree", async () => {
    const h = await harness();
    h.broker.held.set("DEMOC", { qty: 10, cost: 200 });
    await open(h);
    expect(h.broker.orders.size).toBe(0);
  });
  it("stops new orders with the kill switch", async () => {
    const h = await harness();
    await setState(h.db, "kill_switch", "entries");
    expect(await killSwitch(h.db)).toBe("entries");
    await open(h);
    expect(h.broker.orders.size).toBe(0);
  });
});

describe("check 04/05: mandatory exits and source learning", () => {
  it("sells by the deadline without any new news, then scores the source", async () => {
    const h = await harness();
    await open(h);
    h.broker.prices.set("DEMOA", 45);
    h.at("2026-12-16", "10:00");
    await tick(h);
    expect((await all(h, "position_lifecycles"))[0].status).toBe("open");
    h.at("2026-12-16", "14:00"); // inside the exit lead before the second close
    await tick(h);
    const [l] = await all(h, "position_lifecycles");
    expect(l.status).toBe("closed");
    expect(l.exit_reason).toBe("holding-period deadline");
    const [s] = await h.db.query("select * from sources where id='sec-8k-results'");
    expect(s.observations).toBe(1);
    expect(s.score).toBeLessThan(0.5);
    await tick(h);
    expect(await all(h, "source_score_history")).toHaveLength(1);
  });
  it("sells at the next chance if the deadline was missed, and raises an alert", async () => {
    const h = await harness();
    await open(h);
    h.at("2026-12-17", "10:00");
    const r = await tick(h);
    expect(r.errors.join()).toContain("CRITICAL");
    expect((await all(h, "position_lifecycles"))[0].status).toBe("closed");
  });
  it("keeps a position open until the sell actually fills", async () => {
    const h = await harness();
    await open(h);
    h.broker.fillRatio = 0;
    h.at("2026-12-16", "14:00");
    await tick(h);
    expect((await all(h, "position_lifecycles"))[0].status).toBe("closing");
  });
  it("closes on materially bad news for a holding, without shorting", async () => {
    const h = await harness();
    await open(h);
    h.analyst.reply = () => analysisReply("DEMOA", { proposed_action: "SELL_EXISTING", sentiment: "negative" });
    h.at("2026-12-15", "11:00");
    h.news.add(1, nyTime("2026-12-15", "10:45"), "sec-8k-disclosures");
    await tick(h);
    await tick(h);
    expect((await all(h, "position_lifecycles"))[0].status).toBe("closed");
    expect(h.broker.held.size).toBe(0);
  });
});

describe("several ideas in one run", () => {
  const two = async (h: Harness) => {
    h.news.add(1, new Date(h.now().getTime() - 30 * 60_000));
    h.news.add(2, new Date(h.now().getTime() - 30 * 60_000));
    return tick(h);
  };

  it("buys both when the first fill arrives after the order is accepted", async () => {
    const h = await harness();
    const submit = h.broker.submit.bind(h.broker);
    h.broker.submit = async (o) => ({ ...(await submit(o)), status: "accepted", filledQty: 0, filledAvgPrice: null });
    await two(h);
    expect((await all(h, "trade_signals")).map((s) => s.status)).toEqual(["executed", "executed"]);
    expect(h.broker.orders.size).toBe(2);
  });

  it("keeps an idea, and buys nothing, while broker and ledger differ", async () => {
    const h = await harness();
    h.broker.held.set("DEMOC", { qty: 1, cost: 20 });
    await open(h);
    expect(h.broker.orders.size).toBe(0);
    expect((await all(h, "trade_signals"))[0].status).toBe("pending");
    h.broker.held.clear();
    h.at("2026-12-15", "10:05");
    await tick(h);
    expect(h.broker.orders.size).toBe(1);
  });

  it("is not blocked by five higher-ranked ideas waiting for a better quote", async () => {
    const h = await harness();
    const wide = ["WA", "WB", "WC", "WD", "WE"];
    wide.forEach((t, i) => {
      h.broker.prices.set(t, 50);
      h.news.companies.set(String(10 + i).padStart(10, "0"), { ticker: t, issuer: t });
      h.news.add(10 + i, new Date(h.now().getTime() - 30 * 60_000));
    });
    h.analyst.reply = (_s, u) => {
      const ticker = u.match(/"ticker":\s*"([A-Z]+)"/)![1];
      return analysisReply(ticker, { confidence_score: wide.includes(ticker) ? 0.9 : 0.7 });
    };
    const quote = h.broker.quote.bind(h.broker);
    h.broker.quote = async (t) => (wide.includes(t) ? { ticker: t, bid: 45, ask: 50, at: h.now() } : quote(t));
    await tick(h);
    h.at("2026-12-15", "10:05");
    await tick(h);
    h.news.add(1, new Date(h.now().getTime() - 60_000));
    for (const time of ["10:20", "10:25"]) {
      h.at("2026-12-15", time);
      await tick(h);
    }
    expect([...h.broker.orders.values()].map((o) => o.request.ticker)).toEqual(["DEMOA"]);
  });
});
