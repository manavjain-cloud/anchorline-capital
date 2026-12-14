import type { Db } from "@/lib/db/client";

export async function audit(db: Db, at: Date, actor: string, action: string, subject?: string, detail?: unknown) {
  await db.query("insert into audit_events (at, actor, action, subject, detail) values ($1,$2,$3,$4,$5)", [
    at,
    actor,
    action,
    subject ?? null,
    detail === undefined ? null : JSON.stringify(detail),
  ]);
}

export async function getState<T>(db: Db, key: string): Promise<T | undefined> {
  const [row] = await db.query("select value from system_state where key=$1", [key]);
  return row?.value as T | undefined;
}

export async function setState(db: Db, key: string, value: unknown) {
  await db.query(
    "insert into system_state (key, value) values ($1,$2) on conflict (key) do update set value=$2, updated_at=now()",
    [key, JSON.stringify(value)],
  );
}
