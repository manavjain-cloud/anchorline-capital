import { randomUUID } from "node:crypto";
import { audit, getState, setState } from "@/lib/domain/audit";
import { analyze } from "./analyze";
import type { Ctx } from "./context";
import { pollInbox } from "./inbox";
import { ingest } from "./ingest";
import { checkLedger, marketState, syncAccount, syncCalendar } from "./market";
import { executeSignals, reconcile, runExits } from "./orders";
import { sendReportIfDue } from "./report";

const LEASE_MINUTES = 6;
const LATE_AFTER_MINUTES = 20;

export interface TickResult {
  runId: string;
  status: "ok" | "degraded" | "busy";
  steps: Record<string, unknown>;
  errors: string[];
}

/** One bounded, idempotent pass over the whole workflow. Safe to call as often as liked. */
export async function tick(ctx: Ctx): Promise<TickResult> {
  const now = ctx.now();
  const runId = randomUUID();
  const lease = await ctx.db.query(
    `insert into job_leases (name, holder, expires_at) values ('tick', $1, $2)
     on conflict (name) do update set holder=$1, expires_at=$2 where job_leases.expires_at < $3 returning holder`,
    [runId, new Date(now.getTime() + LEASE_MINUTES * 60_000), now],
  );
  if (!lease.length) return { runId, status: "busy", steps: {}, errors: [] };

  const steps: Record<string, unknown> = {};
  const errors = [...ctx.problems];
  await ctx.db.query("insert into job_runs (id, job, started_at, status) values ($1,'tick',$2,'running')", [runId, now]);

  const step = async (name: string, needs: unknown[], fn: () => Promise<unknown>) => {
    if (needs.some((n) => !n)) {
      steps[name] = "setup required";
      return;
    }
    try {
      steps[name] = (await fn()) ?? "ok";
    } catch (e) {
      const message = `${name}: ${(e as Error).message.slice(0, 300)}`;
      errors.push(message);
      steps[name] = "failed";
      await audit(ctx.db, ctx.now(), "system", "step_failed", name, message).catch(() => {});
    }
  };

  try {
    await step("calendar", [ctx.broker], () => syncCalendar(ctx));

    // A gap during market hours means scheduled runs were late or dropped. It is recorded, never hidden.
    const previous = await getState<string>(ctx.db, "heartbeat");
    const m = await marketState(ctx);
    if (previous && m.session) {
      const gap = (now.getTime() - Math.max(Date.parse(previous), new Date(m.session.open_at).getTime())) / 60_000;
      if (gap > LATE_AFTER_MINUTES) {
        errors.push(`scheduler: no run for ${Math.round(gap)} minutes during market hours`);
        await audit(ctx.db, now, "system", "missed_runs", undefined, { minutes: Math.round(gap) });
      }
    }

    await step("account", [ctx.broker], async () => {
      const s = await syncAccount(ctx);
      return { equity: s.account.equity, mismatch: await checkLedger(ctx, s.positions) };
    });
    await step("reconcile", [ctx.broker], () => reconcile(ctx));
    await step("inbox", [ctx.mail], () => pollInbox(ctx));
    await step("exits", [ctx.broker], async () => {
      const r = await runExits(ctx);
      if (r.overdue.length) errors.push(`CRITICAL: exit deadline passed and not confirmed closed: ${r.overdue.join(", ")}`);
      return r;
    });
    await step("report", [ctx.broker], () => sendReportIfDue(ctx));
    await step("ingest", [ctx.news, ctx.broker], async () => {
      const next = m.nextPilotSession;
      if (!next || new Date(next.open_at).getTime() - now.getTime() > 24 * 36e5) return "outside pilot ingest window";
      const r = await ingest(ctx);
      errors.push(...r.failures.map((f) => `ingest: ${f}`));
      return r;
    });
    await step("analyze", [ctx.analyst, ctx.broker], async () => {
      const r = await analyze(ctx);
      if (r.error) errors.push(`analyze: ${r.error}`);
      return r;
    });
    await step("execute", [ctx.broker], () => executeSignals(ctx));
    await step("final_reconcile", [ctx.broker], async () => {
      const r = await reconcile(ctx);
      const s = await syncAccount(ctx);
      await checkLedger(ctx, s.positions);
      return r;
    });
  } finally {
    const status = errors.length ? "degraded" : "ok";
    await ctx.db.query("update job_runs set finished_at=$2, status=$3, detail=$4, error=$5 where id=$1", [
      runId, ctx.now(), status, JSON.stringify(steps), errors.length ? errors.join(" | ").slice(0, 2000) : null,
    ]);
    await setState(ctx.db, "heartbeat", now.toISOString());
    await ctx.db.query("delete from job_leases where name='tick' and holder=$1", [runId]);
  }
  return { runId, status: errors.length ? "degraded" : "ok", steps, errors };
}
