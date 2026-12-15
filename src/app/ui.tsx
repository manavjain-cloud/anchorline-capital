import Link from "next/link";
import type { User } from "@/lib/auth/core";
import { signOut } from "./actions";

const NAV: Record<User["role"], [string, string][]> = {
  karthik: [["/dashboard", "Operations"], ["/trades", "Trades"], ["/news", "News and sources"], ["/system", "Health and cost"], ["/controls", "Controls"], ["/audit", "Audit"], ["/owner", "Owner view"]],
  owner: [["/owner", "Summary"]],
  family: [["/family", "Your family's share"]],
};

const PUBLIC_NAV: [string, string][] = [["/dashboard", "Operations"], ["/trades", "Trades"], ["/news", "News and sources"], ["/system", "Health and cost"], ["/owner", "Owner view"]];

export function Shell({ user, title, children }: { user: User | null; title: string; children: React.ReactNode }) {
  return (
    <>
      <header className="bg-navy text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <span className="font-bold tracking-wide">ANCHORLINE CAPITAL</span>
          <nav aria-label="Main" className="flex flex-1 flex-wrap gap-4 text-sm">
            {(user ? NAV[user.role] : PUBLIC_NAV).map(([href, label]) => (
              <Link key={href} href={href} className="text-white/85 hover:text-white hover:underline">
                {label}
              </Link>
            ))}
          </nav>
          {user ? (
            <form action={signOut}>
              <button className="rounded border border-white/40 px-3 py-1 text-sm">Sign out</button>
            </form>
          ) : (
            <Link href="/" className="text-sm text-white/85 hover:underline">
              Back to overview
            </Link>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
        <h1 className="text-2xl font-bold">{title}</h1>
        {children}
      </main>
    </>
  );
}

export function Card({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-line bg-card p-4">
      {title && <h2 className="mb-3 font-semibold">{title}</h2>}
      {children}
    </section>
  );
}

export function Stats({ items }: { items: [label: string, value: string, note?: string][] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {items.map(([label, value, note]) => (
        <div key={label} className="rounded-lg border border-line bg-card p-4">
          <dt className="text-xs text-muted">{label}</dt>
          <dd className="mt-1 text-xl font-bold tabular-nums">{value}</dd>
          {note && <p className="mt-1 text-xs text-muted">{note}</p>}
        </div>
      ))}
    </dl>
  );
}

export function Table({ head, rows, empty }: { head: string[]; rows: React.ReactNode[][]; empty: string }) {
  if (!rows.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr>{head.map((h) => <th key={h}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Badge({ tone = "neutral", children }: { tone?: "good" | "bad" | "warn" | "neutral"; children: React.ReactNode }) {
  const tones = { good: "bg-teal-soft text-teal", bad: "bg-danger-soft text-danger", warn: "bg-warn-soft text-warn", neutral: "bg-surface text-muted" };
  return <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${tones[tone]}`}>{children}</span>;
}

export function Source({ url, children }: { url: string; children: React.ReactNode }) {
  return /^https:\/\//.test(url) ? (
    <a href={url} target="_blank" rel="noopener noreferrer" className="text-teal underline">
      {children}
    </a>
  ) : (
    <span>{children}</span>
  );
}

export function Trend({ points, label }: { points: { day: string; value: number }[]; label: string }) {
  if (points.length < 2) return <p className="text-sm text-muted">A trend appears after two days of account snapshots.</p>;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const xy = values.map((v, i) => `${(i / (values.length - 1)) * 600},${110 - ((v - min) / span) * 100}`).join(" ");
  return (
    <figure>
      <svg viewBox="0 0 600 120" className="h-32 w-full" role="img" aria-label={`${label}: from ${values[0].toFixed(0)} to ${values.at(-1)!.toFixed(0)} dollars`}>
        <polyline points={xy} fill="none" stroke="var(--color-teal)" strokeWidth="3" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="flex justify-between text-xs text-muted">
        <span>{points[0].day}</span>
        <span>{points.at(-1)!.day}</span>
      </figcaption>
    </figure>
  );
}
