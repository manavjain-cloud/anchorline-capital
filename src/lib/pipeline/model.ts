import { nyDate, nyTime } from "@/lib/domain/calendar";
import { HttpError } from "@/lib/providers/http";
import type { ModelReply } from "@/lib/providers/types";
import type { Ctx } from "./context";

/** Every model call is metered. There is no paid fallback: when quota is gone, we stop. */
export async function callModel(ctx: Ctx, purpose: string, system: string, user: string, schema: unknown): Promise<ModelReply & { durationMs: number }> {
  const started = Date.now();
  const record = (ok: boolean, status: number | null, reply?: ModelReply) =>
    ctx.db.query("insert into model_usage (at, model, purpose, input_tokens, output_tokens, ok, http_status) values ($1,$2,$3,$4,$5,$6,$7)", [
      ctx.now(), reply?.model ?? ctx.analyst!.model, purpose, reply?.inputTokens ?? null, reply?.outputTokens ?? null, ok, status,
    ]);
  try {
    const reply = await ctx.analyst!.generate(system, user, schema);
    await record(true, 200, reply);
    return { ...reply, durationMs: Date.now() - started };
  } catch (e) {
    await record(false, e instanceof HttpError ? e.status : null);
    throw e;
  }
}

export async function callsToday(ctx: Ctx): Promise<number> {
  const since = nyTime(nyDate(ctx.now()), "00:00");
  const [{ count }] = await ctx.db.query("select count(*)::int as count from model_usage where at >= $1", [since]);
  return count;
}
