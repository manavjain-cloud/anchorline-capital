/* eslint-disable @typescript-eslint/no-explicit-any */
import { HttpError, request } from "./http";
import type { Analyst } from "./types";

const BASE = "https://generativelanguage.googleapis.com/v1beta";

/** Busy, rate-limited or unreachable: worth asking the next configured model. */
const UNAVAILABLE = [0, 429, 500, 502, 503, 504];

/** `models` is one name or a comma-separated preference list, all on the same free-tier key. */
export function geminiAnalyst(apiKey: string, models: string): Analyst {
  const list = models.split(",").map((m) => m.trim()).filter(Boolean);
  if (!apiKey || !list.length) throw new Error("GEMINI_API_KEY and GEMINI_MODEL are required.");
  const ask = async (model: string, system: string, user: string, schema: unknown) => {
    const res = await request(
        `${BASE}/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: "user", parts: [{ text: user }] }],
            generationConfig: { temperature: 0.2, responseMimeType: "application/json", responseSchema: schema },
          }),
        },
        { timeoutMs: 30_000 },
      );
      const json: any = await res.json();
      const u = json.usageMetadata ?? {};
      return {
        model,
        text: (json.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? "").join(""),
        requestId: json.responseId,
        inputTokens: u.promptTokenCount,
        outputTokens: u.candidatesTokenCount === undefined ? undefined : u.candidatesTokenCount + (u.thoughtsTokenCount ?? 0),
      };
  };
  return {
    model: list[0],
    async generate(system, user, schema) {
      for (let i = 0; ; i++) {
        try {
          return await ask(list[i], system, user, schema);
        } catch (e) {
          if (i === list.length - 1 || !(e instanceof HttpError) || !UNAVAILABLE.includes(e.status)) throw e;
        }
      }
    },
  };
}

export async function listGeminiModels(apiKey: string): Promise<string[]> {
  const res = await request(`${BASE}/models?pageSize=200`, { headers: { "x-goog-api-key": apiKey } });
  const json: any = await res.json();
  return (json.models ?? [])
    .filter((m: any) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m: any) => String(m.name).replace("models/", ""));
}
