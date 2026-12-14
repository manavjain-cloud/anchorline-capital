import { money, requireRole, when } from "@/lib/web";
import { Badge, Card, Shell, Source, Table } from "../ui";

export const dynamic = "force-dynamic";
const PAGE = 20;

export default async function Trades({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { user, db } = await requireRole("karthik");
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const lifecycles = await db.query(
    `select l.*, n.url, n.title, n.published_at, ts.rationale, ts.confidence, a.model, a.prompt_version
     from position_lifecycles l join news_items n on n.id=l.news_id join trade_signals ts on ts.id=l.signal_id join ai_analyses a on a.id=ts.analysis_id
     order by l.created_at desc limit ${PAGE} offset $1`,
    [(page - 1) * PAGE],
  );
  const ids = lifecycles.map((l) => l.id);
  const orders = await db.query("select * from orders where lifecycle_id = any($1) order by created_at", [ids]);
  const fills = await db.query("select f.*, o.lifecycle_id, o.side from fills f join orders o on o.client_order_id=f.client_order_id where o.lifecycle_id = any($1) order by f.at", [ids]);
  const checks = await db.query("select * from risk_checks where lifecycle_id = any($1) order by at", [ids]);

  return (
    <Shell user={user} title="Trade and position audit">
      {!lifecycles.length && <Card><p className="text-sm text-muted">No positions on this page.</p></Card>}
      {lifecycles.map((l) => {
        const realised = l.sold_qty > 0 ? l.sell_value - l.buy_value * (l.sold_qty / l.bought_qty) : null;
        return (
          <Card key={l.id}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold">{l.ticker}</h2>
              <Badge tone={l.status === "closed" ? "good" : l.status === "cancelled" ? "bad" : "warn"}>{l.status}</Badge>
              <span className="text-sm text-muted">Realised {realised === null ? "not yet" : money(realised)}</span>
            </div>
            <p className="mt-2 text-sm"><b>News ({when(l.published_at)}):</b> <Source url={l.url}>{l.title}</Source></p>
            <p className="mt-1 text-sm"><b>Proposal</b> (confidence {Number(l.confidence).toFixed(2)}, {l.model}, {l.prompt_version}): {l.rationale}</p>
            <p className="mt-1 text-sm"><b>Exit:</b> {l.exit_reason ?? `due by ${when(l.exit_deadline_at)}`}</p>
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-semibold text-teal">Risk checks, orders and fills</summary>
              {checks.filter((c) => c.lifecycle_id === l.id).map((c) => (
                <div key={c.id} className="mt-2 text-xs">
                  <p className="font-semibold">{c.side} risk gate, rules v{c.config_version}, {when(c.at)}: {c.approved ? "approved" : "rejected"}</p>
                  <ul className="ml-4 list-disc">
                    {(c.checks as { name: string; ok: boolean; detail: string }[]).map((x) => <li key={x.name}>{x.ok ? "Pass" : "Fail"}: {x.name} ({x.detail})</li>)}
                  </ul>
                </div>
              ))}
              <Table head={["Submitted", "Side", "Qty", "Status", "Broker order id", "Client order id"]} empty="No orders." rows={orders.filter((o) => o.lifecycle_id === l.id).map((o) => [when(o.created_at), o.side, o.qty, o.status, o.broker_order_id ?? "none", o.client_order_id])} />
              <Table head={["Filled", "Side", "Qty", "Price"]} empty="No fills." rows={fills.filter((f) => f.lifecycle_id === l.id).map((f) => [when(f.at), f.side, f.qty, money(f.price)])} />
            </details>
          </Card>
        );
      })}
      <nav className="flex gap-4 text-sm text-teal">
        {page > 1 && <a href={`?page=${page - 1}`}>Newer</a>}
        {lifecycles.length === PAGE && <a href={`?page=${page + 1}`}>Older</a>}
      </nav>
    </Shell>
  );
}
