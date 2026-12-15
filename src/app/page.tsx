import Link from "next/link";
import ExplodedView from "./exploded-view";

const RULES = [
  "Every position starts from a specific, linked news event",
  "Sold within three US trading days",
  "No stock above 10% of the portfolio, and cash never runs out",
  "No trade is better than a trade without a good reason",
];

export default function Home() {
  return (
    <main>
      <header className="bg-navy px-4 py-14 text-white">
        <div className="mx-auto max-w-5xl">
          <p className="text-sm font-bold tracking-widest text-white/70">ANCHORLINE CAPITAL</p>
          <h1 className="mt-3 max-w-2xl text-3xl font-bold md:text-4xl">A news-driven trading pilot that runs on its own and explains every decision</h1>
          <p className="mt-3 max-w-2xl text-white/80">$100,000 of practice money in an Alpaca paper account, 14 to 18 December 2026. No real money.</p>
          <Link href="/dashboard" className="mt-6 inline-block rounded bg-white px-5 py-2 font-semibold text-[#0f2a44]">Open the dashboard</Link>
        </div>
      </header>
      <ul className="mx-auto grid max-w-5xl gap-3 px-4 py-8 md:grid-cols-4">
        {RULES.map((r) => <li key={r} className="rounded-lg border border-line bg-card p-4 text-sm font-medium">{r}</li>)}
      </ul>
      <h2 className="px-4 text-center text-xl font-bold">How the system works</h2>
      <p className="mb-6 hidden px-4 text-center text-sm text-muted motion-safe:md:block">Scroll to take it apart and put it back together.</p>
      <ExplodedView />
    </main>
  );
}
