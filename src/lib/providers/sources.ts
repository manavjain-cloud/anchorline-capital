import { request } from "./http";
import type { FeedItem, NewsProvider, SourceDef } from "./types";

const SEC_8K = "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=8-K&company=&dateb=&owner=include&count=100&output=atom";

export const SOURCES: SourceDef[] = [
  { id: "sec-8k-results", type: "sec_filing", name: "SEC 8-K: results of operations (item 2.02)", url: SEC_8K, cadenceMinutes: 10 },
  { id: "sec-8k-deals", type: "sec_filing", name: "SEC 8-K: agreements and acquisitions (1.01, 2.01)", url: SEC_8K, cadenceMinutes: 10 },
  { id: "sec-8k-disclosures", type: "sec_filing", name: "SEC 8-K: other material events", url: SEC_8K, cadenceMinutes: 10 },
  { id: "fed-press", type: "official_release", name: "Federal Reserve press releases", url: "https://www.federalreserve.gov/feeds/press_all.xml", cadenceMinutes: 30 },
  { id: "sec-press", type: "official_release", name: "SEC press releases", url: "https://www.sec.gov/news/pressreleases.rss", cadenceMinutes: 60 },
  { id: "bea-news", type: "official_release", name: "US Bureau of Economic Analysis releases", url: "https://apps.bea.gov/rss/rss.xml", cadenceMinutes: 60 },
];

export const ALLOWED_HOSTS = ["www.sec.gov", "data.sec.gov", "www.federalreserve.gov", "apps.bea.gov", "www.bea.gov"];

export function assertAllowedUrl(url: string): URL {
  const u = new URL(url);
  if (u.protocol !== "https:" || !ALLOWED_HOSTS.includes(u.hostname) || u.port) throw new Error(`Source URL not allow-listed: ${u.hostname}`);
  return u;
}

/** Punctuation that press releases in filings commonly use. */
const NAMED: Record<string, string> = { ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", middot: "·", bull: "•", hellip: "…" };

export function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&nbsp;/g, " ")
    .replace(/&([a-z]+);/g, (all, n: string) => NAMED[n] ?? all)
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

export function htmlToText(html: string): string {
  return decodeEntities(html.replace(/<(script|style|ix:header)\b[\s\S]*?<\/\1>/gi, " ").replace(/<\/(p|div|tr|li|h\d)>/gi, "\n").replace(/<[^>]+>/g, " "))
    .replace(/[ \t ]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

const tag = (block: string, name: string) =>
  decodeEntities(block.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i"))?.[1] ?? "").trim();

const parseDate = (s: string) => {
  const d = new Date(s);
  return s && !Number.isNaN(d.getTime()) ? d : null;
};

export function parseSec8k(xml: string): FeedItem[] {
  const items: FeedItem[] = [];
  for (const block of xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? []) {
    const title = tag(block, "title");
    const url = decodeEntities(block.match(/<link[^>]*href="([^"]+)"/)?.[1] ?? "");
    const summary = htmlToText(tag(block, "summary"));
    const cik = title.match(/\((\d{10})\)/)?.[1];
    const accession = (tag(block, "id") + summary).match(/\d{10}-\d{2}-\d{6}/)?.[0];
    if (!cik || !accession || !url) continue;
    const codes = [...summary.matchAll(/Item (\d\.\d\d)/g)].map((m) => m[1]);
    const sourceId = codes.includes("2.02") ? "sec-8k-results" : codes.some((c) => c === "1.01" || c === "2.01") ? "sec-8k-deals" : "sec-8k-disclosures";
    items.push({ sourceId, externalId: accession, url, title, summary, publisher: "SEC EDGAR", publishedAt: parseDate(tag(block, "updated")), cik });
  }
  return items;
}

export function parseRss(xml: string, source: SourceDef): FeedItem[] {
  const items: FeedItem[] = [];
  for (const block of xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/g) ?? []) {
    const url = tag(block, "link") || decodeEntities(block.match(/<link[^>]*href="([^"]+)"/)?.[1] ?? "");
    const title = htmlToText(tag(block, "title"));
    if (!url || !title) continue;
    items.push({
      sourceId: source.id,
      externalId: tag(block, "guid") || tag(block, "id") || url,
      url: url.replace(/^http:/, "https:"),
      title,
      summary: htmlToText(tag(block, "description") || tag(block, "summary")),
      publisher: source.name,
      publishedAt: parseDate(tag(block, "pubDate") || tag(block, "updated") || tag(block, "published")),
    });
  }
  return items;
}

/** Picks the earnings or news exhibit when there is one, otherwise the primary document. */
export function pickDocument(indexHtml: string): string | undefined {
  const rows = indexHtml.match(/<tr[\s\S]*?<\/tr>/g) ?? [];
  const docs = rows
    .map((r) => ({
      href: r.match(/href="([^"]+\.(?:htm|html|txt))"/i)?.[1],
      type: [...r.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => htmlToText(m[1])),
    }))
    .filter((d) => d.href);
  const exhibit = docs.find((d) => d.type.some((t) => /^EX-99/i.test(t)));
  // Amendments are listed as 8-K/A.
  const primary = docs.find((d) => d.type.includes("8-K") || d.type.includes("8-K/A"));
  return (exhibit ?? primary)?.href?.replace("/ix?doc=", "");
}

export function mapTickers(rows: [number, string, string, string | null][]) {
  const byCik = new Map<string, { ticker: string; issuer: string }[]>();
  for (const [cik, name, ticker, exchange] of rows) {
    // Preferred shares, warrants and units carry a suffix and are not traded here.
    if (!exchange || !["Nasdaq", "NYSE"].includes(exchange) || ticker.includes("-")) continue;
    const key = String(cik).padStart(10, "0");
    byCik.set(key, [...(byCik.get(key) ?? []), { ticker, issuer: name }]);
  }
  return (cik: string) => {
    const found = byCik.get(cik);
    return found?.length === 1 ? found[0] : null;
  };
}

export function publicNews(contactEmail: string): NewsProvider {
  if (!contactEmail) throw new Error("SEC_CONTACT_EMAIL is required by SEC fair-access rules.");
  const headers = { "User-Agent": `Anchorline Capital paper-trading pilot ${contactEmail}`, "Accept-Encoding": "gzip" };
  let last = 0;
  let tickers: ReturnType<typeof mapTickers> | undefined;

  const get = async (url: string) => {
    assertAllowedUrl(url);
    const wait = last + 150 - Date.now(); // well under the SEC limit of 10 requests a second
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    const res = await request(url, { headers });
    if (res.url) assertAllowedUrl(res.url);
    return res;
  };

  return {
    sources: SOURCES,
    async list(ids) {
      const wanted = SOURCES.filter((s) => ids.includes(s.id));
      const out: FeedItem[] = [];
      for (const url of new Set(wanted.map((s) => s.url))) {
        const xml = await (await get(url)).text();
        if (url === SEC_8K) out.push(...parseSec8k(xml).filter((i) => ids.includes(i.sourceId)));
        else out.push(...parseRss(xml, wanted.find((s) => s.url === url)!));
      }
      return out;
    },
    async document(item) {
      if (!item.cik) return { url: item.url, text: item.summary };
      const index = await (await get(item.url)).text();
      const href = pickDocument(index);
      if (!href) throw new Error("No readable document in filing index");
      const url = new URL(href, "https://www.sec.gov").toString();
      return { url, text: htmlToText(await (await get(url)).text()).slice(0, 12_000) };
    },
    async tickerFor(cik) {
      if (!tickers) {
        const json = (await (await get("https://www.sec.gov/files/company_tickers_exchange.json")).json()) as { data: [number, string, string, string | null][] };
        tickers = mapTickers(json.data);
      }
      return tickers(cik);
    },
  };
}
