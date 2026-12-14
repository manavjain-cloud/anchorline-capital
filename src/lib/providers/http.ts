export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Timeout plus jittered backoff. Only safe methods are retried; order POSTs never are. */
export async function request(url: string, init: RequestInit = {}, opts: { retries?: number; timeoutMs?: number } = {}): Promise<Response> {
  const method = (init.method ?? "GET").toUpperCase();
  const retries = method === "GET" ? (opts.retries ?? 2) : 0;
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000) });
    } catch (e) {
      if (attempt < retries) {
        await sleep(500 * 2 ** attempt + Math.random() * 300);
        continue;
      }
      throw new HttpError(0, `${method} ${new URL(url).host} failed: ${(e as Error).name}`);
    }
    if (res.ok) return res;
    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      await sleep(1000 * 2 ** attempt + Math.random() * 300);
      continue;
    }
    const body = (await res.text().catch(() => "")).slice(0, 300);
    throw new HttpError(res.status, `${method} ${new URL(url).host}${new URL(url).pathname} returned ${res.status} ${body}`);
  }
}
