/* eslint-disable @typescript-eslint/no-explicit-any */
import { mkdir, readdir, readFile } from "node:fs/promises";
import path from "node:path";

export type Row = Record<string, any>;

export interface Db {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

/** Embedded Postgres for tests and local demo. Never used when DATABASE_URL is set. */
export async function createPglite(dir?: string): Promise<Db> {
  const { PGlite, types } = await import("@electric-sql/pglite");
  if (dir) await mkdir(/* turbopackIgnore: true */ dir, { recursive: true });
  const lite = await PGlite.create(dir, {
    parsers: { [types.DATE]: (v: string) => v, [types.NUMERIC]: Number, [types.INT8]: Number },
  });
  const wrap = (q: any): Db => ({
    query: async <T>(sql: string, params: unknown[] = []) => (await q.query(sql, params)).rows as T[],
    exec: async (sql) => void (await q.exec(sql)),
    tx: (fn) => (q.transaction ? q.transaction((t: unknown) => fn(wrap(t))) : fn(wrap(q))),
    close: async () => void (await q.close?.()),
  });
  return wrap(lite);
}

export async function createPg(url: string): Promise<Db> {
  const pg = (await import("pg")).default;
  pg.types.setTypeParser(1082, (v) => v); // date stays a YYYY-MM-DD string
  pg.types.setTypeParser(1700, Number);
  pg.types.setTypeParser(20, Number);
  const pool = new pg.Pool({ connectionString: url, max: 4 });
  const wrap = (q: any, inTx: boolean): Db => ({
    query: async <T>(sql: string, params: unknown[] = []) => (await q.query(sql, params)).rows as T[],
    exec: async (sql) => void (await q.query(sql)),
    tx: async (fn) => {
      if (inTx) return fn(wrap(q, true));
      const client = await pool.connect();
      try {
        await client.query("begin");
        const out = await fn(wrap(client, true));
        await client.query("commit");
        return out;
      } catch (e) {
        await client.query("rollback");
        throw e;
      } finally {
        client.release();
      }
    },
    close: async () => void (await pool.end()),
  });
  return wrap(pool, false);
}

export async function migrate(db: Db): Promise<string[]> {
  const dir = path.join(/* turbopackIgnore: true */ process.cwd(), "db", "migrations");
  await db.exec("create table if not exists schema_migrations (name text primary key, at timestamptz not null default now())");
  const done = new Set((await db.query("select name from schema_migrations")).map((r) => r.name));
  const applied: string[] = [];
  for (const file of (await readdir(/* turbopackIgnore: true */ dir)).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(file)) continue;
    const sql = await readFile(path.join(/* turbopackIgnore: true */ dir, file), "utf8");
    await db.tx(async (t) => {
      await t.exec(sql);
      await t.query("insert into schema_migrations (name) values ($1)", [file]);
    });
    applied.push(file);
  }
  return applied;
}

const globalDb = globalThis as unknown as { __anchorDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  globalDb.__anchorDb ??= (async () => {
    // Demo data must never reach the real database, so demo mode ignores DATABASE_URL.
    if (process.env.DEMO_MODE === "false") {
      if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required when DEMO_MODE=false.");
      return createPg(process.env.DATABASE_URL);
    }
    const root = process.env.VERCEL ? "/tmp" : path.join(/* turbopackIgnore: true */ process.cwd(), ".data");
    const db = await createPglite(process.env.PGLITE_DIR ?? path.join(root, "demo-db"));
    await migrate(db);
    return db;
  })();
  return globalDb.__anchorDb;
}
