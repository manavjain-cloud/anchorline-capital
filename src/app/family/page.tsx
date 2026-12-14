import { familyView } from "@/lib/views";
import { money, percent, requireRole, when } from "@/lib/web";
import { Card, Shell, Stats, Table, Trend } from "../ui";

export const dynamic = "force-dynamic";

export default async function Family() {
  const { user, db } = await requireRole("family");
  const v = await familyView(db, user);
  if (!v.ready)
    return (
      <Shell user={user} title="Your family's share">
        <Card><p className="text-sm">Setup incomplete. The approved family shares have not been loaded, so no figures are shown.</p></Card>
      </Shell>
    );
  return (
    <Shell user={user} title={`${v.name}: your share`}>
      <p className="text-sm text-muted">Your family holds {v.sharePct}% of the pilot portfolio. Figures are that share of the paper account.</p>
      <Stats
        items={[
          ["Your value", money(v.value), `Snapshot ${when(v.at)}`],
          ["Your starting amount", money(v.startingValue)],
          ["Return", percent(v.returnPct)],
          ["Your cash share", money(v.cash)],
          ["Realised P&L", money(v.realised)],
          ["Unrealised P&L", money(v.unrealised)],
        ]}
      />
      <Card title="Your value by day"><Trend points={v.history} label="Your share" /></Card>
      <Card title="Holdings (your share)">
        <Table head={["Stock", "Value"]} empty="Everything is in cash." rows={v.holdings.map((h) => [h.ticker, money(h.value)])} />
      </Card>
    </Shell>
  );
}
