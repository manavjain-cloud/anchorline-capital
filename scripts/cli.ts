/* Operator commands. Run through the npm scripts in package.json. */
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";

for (const file of [".env.local", ".env"]) if (existsSync(file)) process.loadEnvFile(file);

const [command, ...args] = process.argv.slice(2);
const option = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");

async function main() {
  const { getDb, migrate } = await import("@/lib/db/client");
  const { loadEnv } = await import("@/lib/env");
  const env = loadEnv();

  if (command === "migrate") {
    const applied = await migrate(await getDb());
    console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Database is up to date.");
  } else if (command === "user") {
    const { createUser } = await import("@/lib/auth/core");
    const email = option("email");
    const role = option("role") as "karthik" | "owner" | "family";
    if (!email || !["karthik", "owner", "family"].includes(role)) throw new Error("Usage: npm run user:create -- --email=a@b.co --role=karthik|owner|family [--family=3]");
    let password = process.env.NEW_USER_PASSWORD;
    if (!password) {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      password = await rl.question("Password (12+ characters, visible while typing): ");
      rl.close();
    }
    await createUser(await getDb(), email, password, role, Number(option("family")) || null);
    console.log(`User ${email} (${role}) saved.`);
  } else if (command === "families") {
    const { validateAllocations } = await import("@/lib/domain/allocation");
    const { audit } = await import("@/lib/domain/audit");
    const file = args[0];
    if (!file) throw new Error("Usage: npm run families:load -- families.csv   (columns: family_id,name,share_pct)");
    const rows = readFileSync(file, "utf8").trim().split(/\r?\n/).slice(1).map((line) => {
      const [id, name, share] = line.split(",");
      return { familyId: Number(id), name: (name ?? "").trim(), sharePct: Number(share) };
    });
    const valid = validateAllocations(rows);
    if (!valid.ok) throw new Error(`Not loaded: ${valid.problem}`);
    const db = await getDb();
    await db.tx(async (t) => {
      await t.query("delete from family_allocations");
      for (const r of rows) {
        await t.query("insert into families (id, name) values ($1,$2) on conflict (id) do update set name=$2", [r.familyId, r.name]);
        await t.query("insert into family_allocations (family_id, share_pct) values ($1,$2)", [r.familyId, r.sharePct]);
      }
      await audit(t, new Date(), "operator", "family_allocations_loaded", undefined, { families: rows.length });
    });
    console.log("14 family allocations loaded.");
  } else if (command === "arm" || command === "disarm") {
    const { setState, audit } = await import("@/lib/domain/audit");
    const { activeConfig } = await import("@/lib/domain/config");
    const db = await getDb();
    const config = await activeConfig(db);
    if (command === "arm") {
      console.log("Strategy settings that will be traded:\n", config.settings);
      if (!args.includes("--yes")) return console.log("\nNothing changed. Re-run with --yes to accept these and arm the pilot.");
    }
    const value = command === "arm" ? { at: new Date().toISOString(), configVersion: config.version } : null;
    await setState(db, "armed", value);
    await audit(db, new Date(), "operator", command === "arm" ? "pilot_armed" : "pilot_disarmed", undefined, value);
    console.log(command === "arm" ? "Pilot armed. Orders also need TRADING_ENABLED=true." : "Pilot disarmed.");
  } else if (command === "preflight") {
    const { createContext } = await import("@/lib/pipeline/context");
    const ctx = await createContext();
    console.log(`Mode: ${env.DEMO_MODE ? "DEMO (mock providers, no real account)" : "REAL paper account"}`);
    console.log(`TRADING_ENABLED=${env.TRADING_ENABLED}`);
    for (const key of ["DATABASE_URL", "ALPACA_API_KEY_ID", "ALPACA_API_SECRET_KEY", "GEMINI_API_KEY", "GEMINI_MODEL", "GMAIL_ADDRESS", "GMAIL_APP_PASSWORD", "SEC_CONTACT_EMAIL", "CRON_SHARED_SECRET"] as const)
      console.log(`  ${key}: ${env[key] ? "set" : "NOT SET"}`);
    const probe = async (label: string, fn: () => Promise<string>) => {
      try {
        console.log(`  [ok]   ${label}: ${await fn()}`);
      } catch (e) {
        console.log(`  [fail] ${label}: ${(e as Error).message.slice(0, 250)}`);
      }
    };
    await probe("database", async () => `${(await ctx.db.query("select count(*)::int as n from schema_migrations"))[0].n} migration(s) applied`);
    if (!env.DEMO_MODE) {
      if (ctx.broker) {
        await probe("alpaca paper account", async () => {
          const a = await ctx.broker!.account();
          return `paper=${a.paper}, status=${a.status}, equity=$${a.equity}, cash=$${a.cash}`;
        });
        await probe("alpaca market data", async () => ((await ctx.broker!.quote("AAPL")) ? "latest quote received" : "no quote returned"));
      }
      if (env.GEMINI_API_KEY) {
        const { listGeminiModels } = await import("@/lib/providers/gemini");
        await probe("gemini models", async () => (await listGeminiModels(env.GEMINI_API_KEY)).filter((m) => m.includes("flash")).join(", "));
      }
      if (ctx.analyst) await probe("gemini call", async () => (await ctx.analyst!.generate("Reply with JSON.", "Return {\"ok\":true}", { type: "OBJECT", properties: { ok: { type: "BOOLEAN" } } })).text);
      if (ctx.news) await probe("public sources", async () => `${(await ctx.news!.list(ctx.news!.sources.map((s) => s.id))).length} items`);
      if (ctx.mail) await probe("mailbox (read)", async () => `${(await ctx.mail!.fetchSince(new Date(Date.now() - 864e5))).length} message(s) from the rule owner in the last day`);
    }
    for (const p of ctx.problems) console.log(`  [setup] ${p}`);
  } else if (command === "tick") {
    const { createContext } = await import("@/lib/pipeline/context");
    const { tick } = await import("@/lib/pipeline/tick");
    const result = await tick(await createContext());
    console.log(JSON.stringify(result, null, 2));
  } else {
    throw new Error("Commands: migrate, preflight, user, families, arm, disarm, tick");
  }
  await (await getDb()).close();
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error((e as Error).message);
    process.exit(1);
  },
);
