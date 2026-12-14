/* eslint-disable @typescript-eslint/no-explicit-any */
import { assertPaperUrl, DATA_URL, PAPER_TRADING_URL } from "@/lib/env";
import { HttpError, request } from "./http";
import type { Broker, BrokerOrder } from "./types";

const toOrder = (o: any): BrokerOrder => ({
  id: o.id,
  clientOrderId: o.client_order_id,
  status: o.status,
  filledQty: Number(o.filled_qty ?? 0),
  filledAvgPrice: o.filled_avg_price ? Number(o.filled_avg_price) : null,
});

export function alpacaBroker(keyId: string, secret: string, tradingUrl = PAPER_TRADING_URL): Broker {
  assertPaperUrl(tradingUrl);
  if (!keyId || !secret) throw new Error("Alpaca paper credentials are not configured.");
  const headers = { "APCA-API-KEY-ID": keyId, "APCA-API-SECRET-KEY": secret, "Content-Type": "application/json" };

  const trading = async (path: string, init: RequestInit = {}) => {
    assertPaperUrl(PAPER_TRADING_URL);
    const res = await request(PAPER_TRADING_URL + path, { ...init, headers });
    return res.status === 204 ? null : res.json();
  };
  const orNull = async <T>(p: Promise<T>): Promise<T | null> => {
    try {
      return await p;
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) return null;
      throw e;
    }
  };

  return {
    async account() {
      const a: any = await trading("/v2/account");
      return {
        equity: Number(a.equity),
        cash: Number(a.cash),
        buyingPower: Number(a.buying_power),
        lastEquity: Number(a.last_equity),
        status: a.status,
        blocked: !!(a.trading_blocked || a.account_blocked),
        paper: String(a.account_number).startsWith("PA"),
      };
    },
    async positions() {
      const list: any = await trading("/v2/positions");
      return list.map((p: any) => ({
        ticker: p.symbol,
        qty: Number(p.qty),
        marketValue: Number(p.market_value),
        avgEntryPrice: Number(p.avg_entry_price),
        currentPrice: Number(p.current_price),
        unrealizedPl: Number(p.unrealized_pl),
      }));
    },
    async asset(ticker) {
      const a: any = await orNull(trading(`/v2/assets/${encodeURIComponent(ticker)}`));
      if (!a) return undefined;
      return { ticker: a.symbol, tradable: !!a.tradable && a.status === "active", exchange: a.exchange, class: a.class };
    },
    async quote(ticker) {
      const res = await orNull(request(`${DATA_URL}/v2/stocks/${encodeURIComponent(ticker)}/quotes/latest?feed=iex`, { headers }));
      const q = res ? ((await res.json()) as any).quote : null;
      if (!q) return undefined;
      return { ticker, bid: Number(q.bp), ask: Number(q.ap), at: new Date(q.t) };
    },
    async calendar(start, end) {
      const list: any = await trading(`/v2/calendar?start=${start}&end=${end}`);
      return list.map((d: any) => ({ date: d.date, open: d.open, close: d.close }));
    },
    async submit(o) {
      return toOrder(
        await trading("/v2/orders", {
          method: "POST",
          body: JSON.stringify({
            symbol: o.ticker,
            side: o.side,
            qty: String(o.qty),
            type: o.type,
            time_in_force: "day",
            limit_price: o.type === "limit" ? o.limitPrice!.toFixed(2) : undefined,
            client_order_id: o.clientOrderId,
          }),
        }),
      );
    },
    async orderByClientId(id) {
      const o = await orNull(trading(`/v2/orders:by_client_order_id?client_order_id=${encodeURIComponent(id)}`));
      return o ? toOrder(o) : null;
    },
    async cancel(id) {
      await orNull(trading(`/v2/orders/${encodeURIComponent(id)}`, { method: "DELETE" }));
    },
  };
}
