# Architecture

Next.js (App Router, TypeScript) on Vercel, Neon PostgreSQL, a GitHub Actions scheduler. No ORM: parameterised SQL over `pg`, with embedded PGlite for tests and demo.

```
GitHub Actions -> POST /api/tick (shared secret) -> one bounded tick:
  calendar -> account snapshot + ledger check -> reconcile orders -> read mailbox
  -> mandatory exits -> daily report -> collect filings -> Gemini analysis
  -> deterministic risk gate -> Alpaca paper order -> reconcile
```

Reductions of risk run before anything that adds it. Each step fails on its own and is recorded in `job_runs`.

| Actor in the map | Module |
|---|---|
| Karthik and committee | `pipeline/inbox.ts`, `app/controls` |
| Scheduler and orchestrator | `pipeline/tick.ts`, `.github/workflows/tick.yml` |
| Public news and filings | `providers/sources.ts`, `pipeline/ingest.ts` |
| Alpaca paper API | `providers/alpaca.ts`, `pipeline/market.ts` |
| News processor | `pipeline/ingest.ts` |
| Gemini analyst | `providers/gemini.ts`, `pipeline/analyze.ts` |
| Risk and trade engine | `domain/risk.ts`, `pipeline/orders.ts` |
| Database and learning | `db/migrations`, `domain/scoring.ts` |
| Email | `providers/mail.ts`, `pipeline/report.ts` |
| Dashboards | `app/*`, `lib/views.ts` |

The model receives an evidence packet and returns JSON. It has no broker, database or settings access; `validateAnalysis` rejects unknown tickers, evidence ids and links.

Order safety: decision and intent are committed first, the client order id is deterministic, and after any submit error the broker is queried instead of resending.

Roles: `karthik` (also the administrator), `owner`, `family`. Users are created by the operator with `npm run user:create`; there is no self-registration.
