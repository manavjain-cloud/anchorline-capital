import type { Db } from "@/lib/db/client";

export interface Session {
  date: string;
  open_at: Date;
  close_at: Date;
}

export function nyDate(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** Converts a New York wall-clock time to an instant, daylight saving included. */
export function nyTime(date: string, hhmm: string): Date {
  const guess = new Date(`${date}T${hhmm}:00Z`);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(guess)
      .map((p) => [p.type, p.value]),
  );
  const shown = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return new Date(guess.getTime() + (guess.getTime() - shown));
}

export async function loadSessions(db: Db, from: string, to: string): Promise<Session[]> {
  return db.query<Session>("select date, open_at, close_at from market_sessions where date between $1 and $2 order by date", [from, to]);
}

export function currentSession(sessions: Session[], now: Date): Session | undefined {
  return sessions.find((s) => now >= new Date(s.open_at) && now < new Date(s.close_at));
}

/** The entry session counts as day 1. Nothing is carried past the pilot window. */
export function exitDeadline(sessions: Session[], entryDate: string, holdingSessions: number, pilotEnd: string): Session {
  const from = sessions.findIndex((s) => s.date === entryDate);
  if (from < 0) throw new Error(`No market calendar entry for ${entryDate}`);
  const target = sessions[from + holdingSessions - 1];
  const last = [...sessions].reverse().find((s) => s.date <= pilotEnd && s.date >= entryDate);
  if (!target) {
    if (last && sessions.some((s) => s.date > pilotEnd)) return last;
    throw new Error("Market calendar does not extend to the exit deadline.");
  }
  return last && target.date > last.date ? last : target;
}
