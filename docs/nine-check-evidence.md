# Nine-check evidence matrix

As of 15 December 2026. **No check is fully PASSED**: every one still needs verification against the real services. "Automated (mocked)" means tests pass against mock providers (`npm test`: 56 tests). `npm run preflight` passed on 15 December against the real database, Alpaca paper account, Gemini, public sources and mailbox, with trading off. Gemini was also called for real with synthetic news and a synthetic email on 15 December: both replies passed validation (`gemini-3.5-flash-lite`; the larger models returned 503, busy).

| Check | Components | Automated tests | Manual verification | Evidence | Status |
|---|---|---|---|---|---|
| 01 Problem real | tick, workflow | "unattended end-to-end flow"; "daily report" | Let the workflow run a session untouched | `job_runs`, Health page | Deployed; a manually started GitHub Actions run reached production and finished ok on 15 Dec. No scheduled run observed yet |
| 02 Repeated | calendar, leases | "pilot window", "market calendar", "does not duplicate work", "refuses to overlap", "missed-run gap" | Compare runs with the Actions log for 15 to 18 Dec | `job_runs`, `missed_runs` audit events | Automated (mocked). Scheduler connected on 15 Dec, scheduled runs not yet observed. 14 Dec was missed |
| 03 Input available | sources, ingest | "inputs keep their provenance", "model cannot invent" | Open the news links; `npm run preflight` | `news_items` | Automated (mocked). Fed, SEC and BEA feed URLs answered HTTP 200; EDGAR 8-K feed, ticker mapping (78 of 100) and a results press release read live on 15 Dec |
| 04 Output valuable | orders, reports | "end-to-end flow", "no trade is manufactured", "mandatory exits" | Match order ids in the Alpaca dashboard | `orders`, `fills`, Trades page | Automated (mocked). BLOCKED: Alpaca keys |
| 05 Impact measurable | metrics, scoring | "source score", "then scores the source" | Compare equity with Alpaca | `portfolio_snapshots` | Automated (mocked). BLOCKED: Alpaca keys |
| 06 ROI hypothesis | model_usage, job_runs | covered by the flow tests only | Read the Health and cost page | `model_usage` | Instrumented. Invoiced cost is shown as unknown. No ROI claim |
| 07 Failure risk | env, alpaca, orders | "paper only", "broker failures fail closed" | Preflight must print `paper=true` | `audit_events` | Automated (mocked). LIVE PAPER VERIFIED (read-only, 15 Dec): paper account, $100,000, ACTIVE, 0 positions. Order submission not yet tried |
| 08 Judgment protected | risk, inbox | "deterministic risk gate", "emailed condition changes" | Send a change from the authorised address and check Controls | `config_versions`, `inbound_emails` | Automated (mocked). BLOCKED: mailbox. Gmail authentication headers not yet seen for the real sender |
| 09 Owner clear | auth, views | "access control" | Sign in with each role | `users`, `sessions` | Automated (mocked); roles checked in a local demo browser. BLOCKED: family shares and real users |
