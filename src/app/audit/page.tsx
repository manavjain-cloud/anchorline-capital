import { requireRole, when } from "@/lib/web";
import { Card, Shell, Table } from "../ui";

export const dynamic = "force-dynamic";
const PAGE = 100;

export default async function Audit({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const { user, db } = await requireRole("karthik");
  const { q = "", page: pageParam } = await searchParams;
  const page = Math.max(1, Number(pageParam) || 1);
  const rows = await db.query(
    `select * from audit_events where $1 = '' or action ilike '%'||$1||'%' or subject ilike '%'||$1||'%' or actor ilike '%'||$1||'%' or detail::text ilike '%'||$1||'%'
     order by id desc limit ${PAGE} offset $2`,
    [q.slice(0, 80), (page - 1) * PAGE],
  );
  return (
    <Shell user={user} title="Audit trail">
      <Card>
        <form className="mb-3 flex gap-2">
          <input name="q" defaultValue={q} placeholder="Search action, id or detail" aria-label="Search audit trail" />
          <button className="rounded bg-navy px-4 text-sm font-semibold text-white">Search</button>
        </form>
        <Table
          head={["When", "Actor", "Action", "Subject", "Detail"]}
          empty="No matching events."
          rows={rows.map((r) => [when(r.at), r.actor, r.action, r.subject ?? "", <code key="d" className="block max-w-md break-words text-xs">{r.detail ? JSON.stringify(r.detail).slice(0, 400) : ""}</code>])}
        />
        <nav className="mt-3 flex gap-4 text-sm text-teal">
          {page > 1 && <a href={`?q=${encodeURIComponent(q)}&page=${page - 1}`}>Newer</a>}
          {rows.length === PAGE && <a href={`?q=${encodeURIComponent(q)}&page=${page + 1}`}>Older</a>}
        </nav>
      </Card>
    </Shell>
  );
}
