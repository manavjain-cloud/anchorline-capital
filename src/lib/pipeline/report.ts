import { audit, getState } from "@/lib/domain/audit";
import { activeConfig } from "@/lib/domain/config";
import { nyDate } from "@/lib/domain/calendar";
import type { Ctx } from "./context";
import { marketState } from "./market";
import { COSTS, counts, portfolio, TRADE_TARGET, usageByDay } from "./metrics";

const money = (n: number | null) => (n === null ? "unknown" : `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2 })}`);
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export async function buildReport(ctx: Ctx, date: string, since: Date, final: boolean) {
  const db = ctx.db;
  const at = (d: Date | string) => new Intl.DateTimeFormat("en-GB", { timeZone: ctx.env.DISPLAY_TIMEZONE, dateStyle: "medium", timeStyle: "short" }).format(new Date(d));
  const p = await portfolio(db);
  const c = await counts(db);
  const { version, settings } = await activeConfig(db);
  const sections: { title: string; lines: string[] }[] = [];
  const add = (title: string, lines: string[]) => lines.length && sections.push({ title, lines });

  const fills = await db.query(
    `select f.at, f.qty, f.price, o.side, o.ticker, o.broker_order_id, o.reason, n.title, n.url, rc.approved
     from fills f join orders o on o.client_order_id = f.client_order_id join position_lifecycles l on l.id = o.lifecycle_id
     join news_items n on n.id = l.news_id left join lateral (select approved from risk_checks r where r.lifecycle_id = l.id and r.side = o.side order by id desc limit 1) rc on true
     where f.at > $1 order by f.at`,
    [since],
  );
  const trades = fills.map((f) =>
    `${f.side.toUpperCase()} ${f.qty} ${f.ticker} at ${money(f.price)} on ${at(f.at)} IST (broker order ${f.broker_order_id}).\n  Why: ${f.reason}\n  Risk gate: ${f.approved ? "approved" : "n/a"}. News: ${f.title}\n  Source: ${f.url}`,
  );

  if (!trades.length) {
    const why = await db.query(
      `select coalesce(decision_reason,'no reason recorded') as reason, count(*)::int as n from trade_signals
       where created_at > $1 and status in ('no_trade','rejected','expired') group by 1 order by n desc limit 6`,
      [since],
    );
    const [news] = await db.query("select count(*)::int as n, count(*) filter (where status in ('analysed','linked'))::int as analysed from news_items where retrieved_at > $1", [since]);
    add("No trades: nothing was bought or sold", [
      `${news.n} news items were collected and ${news.analysed} were analysed. No trade met the rules.`,
      ...why.map((w) => `${w.n} x ${w.reason.slice(0, 220)}`),
    ]);
  } else add("Bought and sold since the last report", trades);

  const lifecycles = await db.query(
    "select l.*, n.url from position_lifecycles l join news_items n on n.id = l.news_id where l.status <> 'cancelled' order by l.created_at desc limit 30",
  );
  add("Earlier positions", lifecycles.map((l) => {
    const realised = l.sold_qty > 0 ? l.sell_value - l.buy_value * (l.sold_qty / l.bought_qty) : 0;
    const live = p.positions.find((x) => x.ticker === l.ticker);
    return l.status === "closed"
      ? `${l.ticker}: closed, realised ${money(realised)} (${l.exit_reason ?? "exit"}). ${l.url}`
      : `${l.ticker}: ${l.status}, unrealised ${live ? money(live.unrealizedPl) : "unknown"}, must be sold by ${at(l.exit_deadline_at)} IST. ${l.url}`;
  }));

  add("Portfolio", [
    `Equity ${money(p.equity)} (${p.totalReturnPct === null ? "unknown" : `${p.totalReturnPct.toFixed(2)}%`} against $100,000). Cash ${money(p.cash)}. Invested ${money(p.equity === null || p.cash === null ? null : p.equity - p.cash)}.`,
    `Realised P&L ${money(p.realised)}. Unrealised P&L ${money(p.unrealised)}.`,
    `Orders submitted ${c.submitted}, filled ${c.filled}, completed round trips ${c.completed} of the ${TRADE_TARGET} target. No trade is ever forced to reach it.`,
  ]);

  const [usage] = await usageByDay(db);
  add("Running cost", [
    usage ? `AI calls on ${usage.day}: ${usage.calls} (${usage.failed} failed), ${usage.input_tokens ?? "unknown"} input and ${usage.output_tokens ?? "unknown"} output tokens.` : "No AI calls recorded.",
    ...COSTS.map((x) => `${x.item}: ${x.amount} (${x.basis}).`),
  ]);

  const failures = await db.query("select job, error, started_at from job_runs where started_at > $1 and status <> 'ok' order by started_at desc limit 8", [since]);
  const rejected = await db.query("select ticker, side, error from orders where status='rejected' and updated_at > $1", [since]);
  const changes = await db.query("select * from config_versions where effective_at > $1 and changed_by <> 'system' order by id", [since]);
  const emails = await db.query("select subject, status, reason from inbound_emails where received_at > $1 and status <> 'ignored' order by received_at", [since]);
  const mismatch = await getState<string>(db, "reconciliation_mismatch");
  add("Problems", [
    ...ctx.problems.map((x) => `Setup: ${x}`),
    ...(mismatch ? [`Broker and ledger disagree, new entries are blocked: ${mismatch}`] : []),
    ...rejected.map((r) => `Rejected ${r.side} order for ${r.ticker}: ${r.error}`),
    ...failures.map((f) => `${f.job} at ${at(f.started_at)} IST: ${String(f.error ?? "degraded").slice(0, 200)}`),
  ]);
  add("Condition changes", [
    ...changes.map((v) => `Version ${v.id} from ${at(v.effective_at)} IST: ${v.reason}`),
    ...emails.map((e) => `Email "${e.subject}": ${e.status} (${e.reason})`),
    `Active rules (version ${version}): max ${settings.maxPositionPct}% per stock, size ${settings.targetPositionPct}%, hold at most ${settings.maxHoldingSessions} sessions, minimum confidence ${settings.minConfidence}.${settings.restrictions.length ? ` Restrictions: ${settings.restrictions.join("; ")}.` : ""}${settings.pauseNewEntries ? " New entries are paused." : ""}`,
  ]);

  const [run] = await db.query("select id from job_runs order by started_at desc limit 1");
  const degraded = sections.some((s) => s.title === "Problems");
  const header = `${final ? "Final" : "Daily"} report for ${date}. ${degraded ? "The system ran with problems, listed below." : "The system ran normally."} Run ID: ${run?.id ?? "none recorded"}. Paper trading only; not investment advice.`;
  const text = [header, ...sections.map((s) => `\n## ${s.title}\n${s.lines.map((l) => `- ${l}`).join("\n")}`)].join("\n");
  const link = (s: string) => escapeHtml(s).replace(/https:\/\/[^\s<]+/g, (u) => `<a href="${u}">${u}</a>`).replace(/\n/g, "<br>");
  const html = `<div style="font-family:Arial,sans-serif;max-width:680px;color:#0f2a44"><p>${escapeHtml(header)}</p>${sections
    .map((s) => `<h3 style="border-bottom:2px solid #1f7a6d">${escapeHtml(s.title)}</h3><ul>${s.lines.map((l) => `<li style="margin-bottom:8px">${link(l)}</li>`).join("")}</ul>`)
    .join("")}</div>`;
  const subject = `Anchorline ${final ? "final" : "daily"} report ${date}: ${fills.length ? `${fills.length} fill(s)` : "no trades"}`;
  return { subject, text, html };
}

/** Sends at most one report per session, before the open (late if the scheduler was late). */
export async function sendReportIfDue(ctx: Ctx): Promise<{ sent?: string; skipped: string }> {
  const now = ctx.now();
  const m = await marketState(ctx);
  const { settings } = await activeConfig(ctx.db);
  const pilot = m.sessions.filter((s) => s.date >= ctx.env.PILOT_START_DATE && s.date <= ctx.env.PILOT_END_DATE);
  const due = pilot.find((s) => now.getTime() >= new Date(s.open_at).getTime() - settings.reportLeadMinutes * 60_000 && now < new Date(s.close_at));
  const last = pilot.at(-1);
  const final = !due && !!last && now >= new Date(last.close_at) && nyDate(now) <= ctx.env.PILOT_END_DATE;
  if (!due && !final) return { skipped: "not due" };
  const date = due?.date ?? last!.date;
  const key = `${final ? "final" : "daily"}:${date}`;

  const [existing] = await ctx.db.query("select status, attempts, created_at from outbound_reports where idempotency_key=$1", [key]);
  if (existing && (existing.status === "sent" || existing.attempts >= 4)) return { skipped: `already ${existing.status}` };
  if (existing?.status === "sending" && now.getTime() - new Date(existing.created_at).getTime() < 10 * 60_000) return { skipped: "in progress" };

  const [previous] = await ctx.db.query("select sent_at from outbound_reports where status='sent' order by sent_at desc limit 1");
  const since = previous ? new Date(previous.sent_at) : new Date(`${ctx.env.PILOT_START_DATE}T00:00:00Z`);
  const report = await buildReport(ctx, date, since, final);
  await ctx.db.query(
    `insert into outbound_reports (idempotency_key, session_date, recipient, subject, text_body, html_body, status, attempts, created_at)
     values ($1,$2,$3,$4,$5,$6,'sending',1,$7)
     on conflict (idempotency_key) do update set subject=$4, text_body=$5, html_body=$6, status='sending', attempts=outbound_reports.attempts+1, created_at=$7`,
    [key, date, ctx.env.REPORT_TO, report.subject, report.text, report.html, now],
  );
  try {
    if (!ctx.mail) throw new Error("mail is not configured");
    const { id } = await ctx.mail.send({ to: ctx.env.REPORT_TO, key, ...report });
    await ctx.db.query("update outbound_reports set status='sent', provider_message_id=$2, sent_at=$3, error=null where idempotency_key=$1", [key, id, now]);
    await audit(ctx.db, now, "system", "report_sent", key, { messageId: id });
    return { sent: key, skipped: "" };
  } catch (e) {
    await ctx.db.query("update outbound_reports set status='failed', error=$2 where idempotency_key=$1", [key, (e as Error).message.slice(0, 300)]);
    throw new Error(`report ${key} failed: ${(e as Error).message}`);
  }
}
