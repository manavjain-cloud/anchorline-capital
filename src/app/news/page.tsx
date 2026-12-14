import { SCORE_VERSION, shouldFollow } from "@/lib/domain/scoring";
import { requireRole, when } from "@/lib/web";
import { Badge, Card, Shell, Source, Table } from "../ui";

export const dynamic = "force-dynamic";
const PAGE = 50;

export default async function News({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const { user, db } = await requireRole("karthik");
  const { q = "", status = "", page: pageParam } = await searchParams;
  const page = Math.max(1, Number(pageParam) || 1);
  const [items, sources, history] = await Promise.all([
    db.query(
      `select * from news_items where ($1 = '' or title ilike '%'||$1||'%' or ticker ilike $1 or issuer ilike '%'||$1||'%') and ($2 = '' or status = $2)
       order by retrieved_at desc, published_at desc nulls last limit ${PAGE} offset $3`,
      [q.slice(0, 80), status.slice(0, 20), (page - 1) * PAGE],
    ),
    db.query("select * from sources order by id"),
    db.query("select * from source_score_history order by id desc limit 30"),
  ]);

  return (
    <Shell user={user} title="News and source intelligence">
      <Card title="How far each source is trusted">
        <Table
          head={["Source", "Score", "Closed trades", "Followed", "Last success", "Last error"]}
          empty="Sources are registered on the first scheduled run."
          rows={sources.map((s) => [
            <Source key="s" url={s.url}>{s.name}</Source>,
            Number(s.score).toFixed(3),
            s.observations,
            s.enabled && shouldFollow(s.score, s.observations) ? "Yes" : "No",
            when(s.last_success_at),
            s.last_error ?? "none",
          ])}
        />
        <p className="mt-2 text-xs text-muted">Formula {SCORE_VERSION}: (wins + 2.5) / (closed trades + 5). It is a working heuristic, not proof that a source caused a result.</p>
      </Card>
      <Card title="Score history">
        <Table head={["When", "Source", "Outcome", "Score", "Trades"]} empty="No closed trades yet." rows={history.map((h) => [when(h.at), h.source_id, h.outcome, `${Number(h.score_before).toFixed(3)} to ${Number(h.score_after).toFixed(3)}`, h.observations])} />
      </Card>
      <Card title="News and filings">
        <form className="mb-3 flex flex-wrap gap-2">
          <input name="q" defaultValue={q} placeholder="Title, issuer or ticker" aria-label="Search" />
          <select name="status" defaultValue={status} aria-label="Status">
            <option value="">All statuses</option>
            {["validated", "analysed", "linked", "rejected"].map((s) => <option key={s}>{s}</option>)}
          </select>
          <button className="rounded bg-navy px-4 text-sm font-semibold text-white">Search</button>
        </form>
        <Table
          head={["Published", "Retrieved", "Stock", "Title", "Status", "Reason"]}
          empty="No matching items."
          rows={items.map((n) => [when(n.published_at), when(n.retrieved_at), n.ticker ?? "none", <Source key="s" url={n.url}>{n.title}</Source>, <Badge key="b" tone={n.status === "linked" ? "good" : n.status === "rejected" ? "bad" : "neutral"}>{n.status}</Badge>, n.reason ?? ""])}
        />
        <nav className="mt-3 flex gap-4 text-sm text-teal">
          {page > 1 && <a href={`?q=${encodeURIComponent(q)}&status=${encodeURIComponent(status)}&page=${page - 1}`}>Newer</a>}
          {items.length === PAGE && <a href={`?q=${encodeURIComponent(q)}&status=${encodeURIComponent(status)}&page=${page + 1}`}>Older</a>}
        </nav>
      </Card>
    </Shell>
  );
}
