# Anchorline Capital: news-driven paper-trading pilot

Unattended US-equity paper trading from public filings, with deterministic committee limits, emailed rule changes, a daily report and dashboards. The portfolio, trades, news, health and owner pages are public and read-only; controls, audit trail and family views need a sign-in (`/login`, not linked from the site). Paper account only. Not investment advice.

**Status:** built and tested against mock services. A Neon project (`anchorline-capital`, AWS us-east-1) holds the schema, and the app has connected to it. Gemini has answered the app's prompts with made-up news; the Alpaca paper account has passed a read-only check (no order sent yet); the mailbox sign-in works. Deployed to https://anchorline-capital-mj-3d6b.vercel.app Armed with paper trading on since 15 December 2026; no order has been sent yet. See `docs/nine-check-evidence.md`.

## Run the demo locally

Requires Node 22 or newer.

```
npm install
npm run demo     # synthetic data; logins written to .data/demo-logins.txt
npm run dev      # http://localhost:3000
```

Stop the dev server before running `npm run demo` again.

## Checks

```
npm run lint
npm run typecheck
npm test
npm run build
```

## Commands

| Command | Does |
|---|---|
| `npm run db:migrate` | Apply database migrations |
| `npm run preflight` | Test each real connection without trading |
| `npm run user:create` | Create or reset a user |
| `npm run families:load -- file.csv` | Load the 14 family shares |
| `npm run arm -- --yes` / `disarm` | Accept strategy settings and allow positions |
| `npm run tick` | Run one scheduler pass |

## Going live and operating

See `docs/operations-runbook.md`. Variables are in `docs/environment-variables.md`.

## Known limitations

- The free scheduler can be late or skip runs. Gaps are detected and shown; timing is not guaranteed.
- News coverage is SEC 8-K filings plus a few official release feeds, not all market news.
- Prices come from the free IEX feed.
- Strategy settings are proposals with no evidence that they make money.
- Sign-in attempts are limited per email address, so someone could lock an account for 15 minutes.
- More in `docs/free-tier-limitations.md` and `docs/assumptions-and-open-questions.md`.
