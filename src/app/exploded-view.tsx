"use client";

import { motion, useScroll, useTransform, type MotionValue } from "framer-motion";
import { useRef } from "react";

const MODULES = [
  { title: "News and filings", text: "SEC EDGAR 8-Ks and official releases", out: [14, 14], flow: [13, 30] },
  { title: "Normalisation", text: "Provenance, ticker mapping, duplicates removed", out: [50, 7], flow: [38, 30] },
  { title: "Gemini analysis", text: "Proposes an action with cited evidence", out: [86, 14], flow: [62, 30] },
  { title: "Risk gate", text: "Code alone decides: 10% cap, cash, evidence", out: [91, 50], flow: [87, 30] },
  { title: "Alpaca paper execution", text: "Simulated orders, reconciled fills", out: [86, 86], flow: [87, 70] },
  { title: "Neon audit and learning", text: "Every decision kept, sources re-scored", out: [50, 93], flow: [62, 70] },
  { title: "Email reporting", text: "Daily report, authenticated rule changes", out: [14, 86], flow: [38, 70] },
  { title: "Stakeholder dashboards", text: "Karthik, Mr Anand, 14 families", out: [9, 50], flow: [13, 70] },
] as const;

const STOPS = [0, 0.08, 0.38, 0.55, 0.85, 1];

function Module({ i, progress }: { i: number; progress: MotionValue<number> }) {
  const m = MODULES[i];
  const series = (axis: 0 | 1) => ["50%", "50%", `${m.out[axis]}%`, `${m.out[axis]}%`, `${m.flow[axis]}%`, `${m.flow[axis]}%`];
  const left = useTransform(progress, STOPS, series(0));
  const top = useTransform(progress, STOPS, series(1));
  const opacity = useTransform(progress, [0, 0.08, 0.2], [0, 0, 1]);
  return (
    <motion.li style={{ left, top, opacity }} className="absolute w-44 -translate-x-1/2 -translate-y-1/2 lg:w-52">
      <div className="rounded-lg border border-line bg-white p-3 shadow-sm">
        <p className="text-xs font-bold text-teal">Step {i + 1}</p>
        <p className="text-sm font-semibold">{m.title}</p>
        <p className="mt-1 text-xs text-muted">{m.text}</p>
      </div>
    </motion.li>
  );
}

function Mockup() {
  return (
    <div aria-hidden className="w-72 overflow-hidden rounded-xl border border-line bg-white shadow-xl lg:w-96">
      <div className="bg-navy px-4 py-2 text-xs font-bold text-white">Operations dashboard (illustration)</div>
      <div className="grid grid-cols-3 gap-2 p-3">
        {["Equity", "Cash", "Positions"].map((l) => (
          <div key={l} className="rounded border border-line p-2 text-xs text-muted">
            {l}
            <div className="mt-2 h-2 rounded bg-navy/20" />
          </div>
        ))}
      </div>
      <svg viewBox="0 0 300 70" className="w-full px-3">
        <polyline points="0,55 40,48 80,52 120,35 160,40 200,22 240,30 300,12" fill="none" stroke="var(--color-teal)" strokeWidth="3" />
      </svg>
      <div className="space-y-2 p-3">
        {[80, 65, 72].map((w) => <div key={w} className="h-2 rounded bg-surface" style={{ width: `${w}%` }} />)}
      </div>
    </div>
  );
}

export default function ExplodedView() {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
  const mockOpacity = useTransform(scrollYProgress, [0, 0.55, 0.75], [1, 1, 0]);
  const mockScale = useTransform(scrollYProgress, [0.1, 0.38], [1, 0.82]);
  const flowOpacity = useTransform(scrollYProgress, [0.78, 0.9], [0, 1]);

  return (
    <>
      {/* Animated version: wide screens with motion allowed. */}
      <section ref={ref} aria-label="How the system works" className="relative hidden h-[320vh] md:block motion-reduce:!hidden">
        <div className="sticky top-0 mx-auto h-screen max-h-[760px] max-w-5xl overflow-hidden">
          <motion.div style={{ opacity: mockOpacity, scale: mockScale }} className="absolute inset-0 flex items-center justify-center">
            <Mockup />
          </motion.div>
          <motion.div style={{ opacity: flowOpacity }} aria-hidden className="absolute inset-0">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full">
              <path d="M13 30 H87 V70 H13" fill="none" stroke="var(--color-teal)" strokeWidth="2" strokeDasharray="6 5" vectorEffect="non-scaling-stroke" />
            </svg>
            <p className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-lg font-bold">One path from news to report. No step is approved by hand.</p>
          </motion.div>
          <ol className="absolute inset-0">
            {MODULES.map((m, i) => <Module key={m.title} i={i} progress={scrollYProgress} />)}
          </ol>
        </div>
      </section>
      {/* Static version: phones and reduced motion. */}
      <section aria-label="How the system works" className="mx-auto max-w-xl px-4 md:hidden motion-reduce:!block">
        <ol className="space-y-2 border-l-2 border-teal pl-4">
          {MODULES.map((m, i) => (
            <li key={m.title} className="rounded-lg border border-line bg-white p-3">
              <p className="text-sm font-semibold">{i + 1}. {m.title}</p>
              <p className="text-xs text-muted">{m.text}</p>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
