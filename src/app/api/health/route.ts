import { getDb } from "@/lib/db/client";
import { getState } from "@/lib/domain/audit";

export const dynamic = "force-dynamic";

/** Public liveness only: no portfolio or configuration data. */
export async function GET() {
  try {
    const heartbeat = await getState<string>(await getDb(), "heartbeat");
    return Response.json({ ok: true, lastRun: heartbeat ?? null });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
