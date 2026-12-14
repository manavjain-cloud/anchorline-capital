import { secretMatches } from "@/lib/auth/core";
import { createContext } from "@/lib/pipeline/context";
import { tick } from "@/lib/pipeline/tick";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Called by the scheduler. Authenticated with a shared secret; safe to call repeatedly. */
export async function POST(request: Request) {
  const given = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!secretMatches(given, process.env.CRON_SHARED_SECRET ?? "")) return Response.json({ error: "unauthorised" }, { status: 401 });
  try {
    const result = await tick(await createContext());
    return Response.json(result);
  } catch (e) {
    console.error("tick failed:", (e as Error).message);
    return Response.json({ error: "tick failed" }, { status: 500 });
  }
}
