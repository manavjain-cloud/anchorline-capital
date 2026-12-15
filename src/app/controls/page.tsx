import { getState } from "@/lib/domain/audit";
import { activeConfig, HARD } from "@/lib/domain/config";
import { requireRole, when } from "@/lib/web";
import { setArmed, setKillSwitch, updateSettings } from "../actions";
import { Badge, Card, Shell, Table } from "../ui";

export const dynamic = "force-dynamic";

const FIELDS: [string, string][] = [
  ["targetPositionPct", "Size of each new position (% of equity)"],
  ["maxPositionPct", `Maximum per stock (%, never above ${HARD.maxPositionPct})`],
  ["maxHoldingSessions", `Maximum holding (trading days, never above ${HARD.maxHoldingSessions})`],
  ["minConfidence", "Minimum weighted confidence (0.5 to 0.95)"],
  ["minCashReservePct", "Cash kept back (%)"],
  ["maxNewPositionsPerDay", "New positions per day"],
  ["maxQuoteAgeSeconds", "Oldest usable quote (seconds)"],
  ["maxSpreadPct", "Widest usable spread (%)"],
  ["minPriceUsd", "Lowest share price ($)"],
  ["maxNewsAgeHours", "Oldest usable news (hours)"],
  ["exitLeadMinutes", "Start deadline exits this long before the close (minutes)"],
  ["reportLeadMinutes", "Send report this long before the open (minutes)"],
  ["maxAiCallsPerDay", "Model calls per day"],
];

export default async function Controls({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const { user, db } = await requireRole("karthik");
  const { error, saved } = await searchParams;
  const [config, versions, kill, armed, paper, inbox] = await Promise.all([
    activeConfig(db),
    db.query("select * from config_versions order by id desc limit 20"),
    getState<string>(db, "kill_switch"),
    getState<{ at: string }>(db, "armed"),
    getState<boolean>(db, "paper_confirmed"),
    db.query("select * from inbound_emails order by received_at desc limit 15"),
  ]);
  const set = (name: string) => (process.env[name] ? "Set" : "Not set");
  const settings = config.settings as Record<string, unknown>;

  return (
    <Shell user={user} title="Configuration and controls">
      {error && <p role="alert" className="rounded bg-danger-soft p-3 text-sm text-danger">Rejected: a value is outside the permitted range.</p>}
      {saved && <p role="status" className="rounded bg-teal-soft p-3 text-sm text-teal">Saved as a new version.</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Stop new orders">
          <p className="text-sm">Current: <Badge tone={!kill || kill === "off" ? "good" : "bad"}>{kill ?? "off"}</Badge></p>
          <form action={setKillSwitch} className="mt-3 flex flex-wrap gap-2">
            <button name="value" value="entries" className="rounded bg-danger px-3 py-2 text-sm font-semibold text-white">Stop new buying</button>
            <button name="value" value="all" className="rounded border border-danger px-3 py-2 text-sm font-semibold text-danger">Stop all orders, including exits</button>
            <button name="value" value="off" className="rounded border border-line px-3 py-2 text-sm">Resume</button>
          </form>
        </Card>
        <Card title="Arm the pilot">
          <p className="text-sm">
            {armed ? `Armed ${when(armed.at)}.` : "Not armed. No position can be opened."} TRADING_ENABLED is {process.env.TRADING_ENABLED === "true" ? "true" : "false"}.
          </p>
          <form action={setArmed} className="mt-3 space-y-2 text-sm">
            {!armed && (
              <label className="flex items-start gap-2">
                <input type="checkbox" name="accept" required /> I have reviewed the strategy settings below and accept them for paper trading.
              </label>
            )}
            <button name="value" value={armed ? "disarm" : "arm"} className="rounded bg-navy px-3 py-2 font-semibold text-white">{armed ? "Disarm" : "Arm paper pilot"}</button>
          </form>
        </Card>
      </div>
      <Card title={`Strategy settings (version ${config.version})`}>
        <form action={updateSettings} className="grid gap-3 md:grid-cols-2">
          {FIELDS.map(([key, label]) => (
            <label key={key} className="text-sm">
              {label}
              <input name={key} type="number" step="any" defaultValue={String(settings[key])} className="mt-1 w-full" />
            </label>
          ))}
          <div><button className="rounded bg-navy px-4 py-2 text-sm font-semibold text-white">Save settings</button></div>
        </form>
        <p className="mt-3 text-sm">
          Emailed conditions: excluded {config.settings.excludedTickers.join(", ") || "none"}; allowed only {config.settings.allowedTickers.join(", ") || "any"}; restrictions {config.settings.restrictions.join("; ") || "none"}; new entries {config.settings.pauseNewEntries ? "paused" : "allowed"}.
        </p>
        <p className="mt-1 text-xs text-muted">Fixed and not editable: news evidence is required, cash stays positive, paper account only.</p>
      </Card>
      <Card title="Connections">
        <Table
          head={["Item", "State"]}
          empty=""
          rows={[
            ["Paper account identity", paper ? "Confirmed" : "Not confirmed"],
            ["Alpaca paper keys", set("ALPACA_API_KEY_ID")],
            ["Gemini key and model", `${set("GEMINI_API_KEY")} / ${set("GEMINI_MODEL")}`],
            ["Mailbox", process.env.GMAIL_ADDRESS && process.env.GMAIL_APP_PASSWORD ? "Set" : "Setup required"],
            ["Pilot window", `${process.env.PILOT_START_DATE ?? "2026-12-14"} to ${process.env.PILOT_END_DATE ?? "2026-12-18"} (New York dates)`],
          ]}
        />
      </Card>
      <Card title="Version history">
        <Table head={["Version", "Effective", "Changed by", "Reason"]} empty="" rows={versions.map((v) => [v.id, when(v.effective_at), v.changed_by, v.reason])} />
      </Card>
      <Card title="Inbound email decisions">
        <Table head={["Received", "From", "Subject", "Result", "Why"]} empty="No email processed." rows={inbox.map((m) => [when(m.received_at), m.from_address, m.subject, m.status, m.reason])} />
      </Card>
    </Shell>
  );
}
