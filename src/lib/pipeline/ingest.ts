import { createHash, randomUUID } from "node:crypto";
import { audit } from "@/lib/domain/audit";
import { activeConfig } from "@/lib/domain/config";
import { shouldFollow } from "@/lib/domain/scoring";
import { assertAllowedUrl } from "@/lib/providers/sources";
import type { FeedItem } from "@/lib/providers/types";
import type { Ctx } from "./context";

const MAX_DOCUMENTS_PER_RUN = 12;

export async function seedSources(ctx: Ctx) {
  for (const s of ctx.news!.sources) {
    await ctx.db.query(
      "insert into sources (id, type, name, url, cadence_minutes) values ($1,$2,$3,$4,$5) on conflict (id) do nothing",
      [s.id, s.type, s.name, s.url, s.cadenceMinutes],
    );
  }
}

const hash = (text: string) => createHash("sha256").update(text.toLowerCase().replace(/\s+/g, " ").trim()).digest("hex");

export async function ingest(ctx: Ctx): Promise<{ stored: number; rejected: number; failures: string[] }> {
  await seedSources(ctx);
  const now = ctx.now();
  const { settings } = await activeConfig(ctx.db);
  const due = (await ctx.db.query("select * from sources where enabled")).filter(
    (s) => shouldFollow(s.score, s.observations) && (!s.last_attempt_at || now.getTime() - new Date(s.last_attempt_at).getTime() >= s.cadence_minutes * 60_000 - 30_000),
  );
  const result = { stored: 0, rejected: 0, failures: [] as string[] };
  if (!due.length) return result;

  // Fetch per feed so one failing publisher does not hide the others.
  const items: FeedItem[] = [];
  for (const url of new Set(due.map((s) => s.url as string))) {
    const ids = due.filter((s) => s.url === url).map((s) => s.id as string);
    await ctx.db.query("update sources set last_attempt_at=$2 where id = any($1)", [ids, now]);
    try {
      items.push(...(await ctx.news!.list(ids)));
      await ctx.db.query("update sources set last_success_at=$2, last_error=null where id = any($1)", [ids, now]);
    } catch (e) {
      const message = (e as Error).message.slice(0, 300);
      result.failures.push(`${ids.join(",")}: ${message}`);
      await ctx.db.query("update sources set last_error=$2 where id = any($1)", [ids, message]);
    }
  }

  const held = new Set((await ctx.db.query("select ticker from position_lifecycles where status in ('open','closing')")).map((r) => r.ticker));
  let documents = 0;
  items.sort((a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0));

  for (const item of items) {
    const [seen] = await ctx.db.query("select 1 from news_items where (source_id=$1 and external_id=$2) or url=$3", [item.sourceId, item.externalId, item.url]);
    if (seen) continue;

    const store = async (status: "validated" | "rejected", reason: string | null, extra: { url?: string; body?: string; ticker?: string; issuer?: string } = {}) => {
      const body = extra.body ?? item.summary;
      const url = extra.url ?? item.url;
      const rows = await ctx.db.query(
        `insert into news_items (id, source_id, external_id, url, title, body, publisher, ticker, issuer, published_at, retrieved_at, content_hash, status, reason)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) on conflict do nothing returning id`,
        [randomUUID(), item.sourceId, item.externalId, url, item.title.slice(0, 300), body, item.publisher, extra.ticker ?? null, extra.issuer ?? null,
          item.publishedAt, now, hash(status === "validated" ? body : `${item.externalId} ${body}`), status, reason],
      );
      if (rows.length) result[status === "validated" ? "stored" : "rejected"]++;
    };

    try {
      assertAllowedUrl(item.url);
    } catch (e) {
      await store("rejected", (e as Error).message);
      continue;
    }
    if (!item.publishedAt) {
      await store("rejected", "no publication timestamp");
      continue;
    }
    const age = (now.getTime() - item.publishedAt.getTime()) / 36e5;
    if (age > settings.maxNewsAgeHours) {
      await store("rejected", `stale: published ${age.toFixed(0)} hours ago`);
      continue;
    }

    let company: { ticker: string; issuer: string } | null = null;
    if (item.cik) {
      try {
        company = await ctx.news!.tickerFor(item.cik);
      } catch (e) {
        result.failures.push(`ticker map: ${(e as Error).message}`);
        continue;
      }
      if (!company) {
        await store("rejected", "issuer is not listed on NYSE/Nasdaq or maps to more than one ticker");
        continue;
      }
    }

    // Company filings are fetched in full, a bounded number per run; holdings come first.
    if (company && documents >= MAX_DOCUMENTS_PER_RUN && !held.has(company.ticker)) continue;
    try {
      const doc = company ? await ctx.news!.document(item) : { url: item.url, text: item.summary || item.title };
      if (company) documents++;
      await store("validated", null, { url: doc.url, body: doc.text, ticker: company?.ticker, issuer: company?.issuer });
    } catch (e) {
      result.failures.push(`document ${item.externalId}: ${(e as Error).message}`);
    }
  }
  if (result.stored || result.rejected) await audit(ctx.db, now, "system", "news_ingested", undefined, result);
  return result;
}
