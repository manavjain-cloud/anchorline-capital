# Requirements matrix

Source: `AI End Term build tool brief.pdf` (both pages), then the component map, then the master prompt.

| # | Requirement (brief) | Where it is implemented |
|---|---|---|
| R1 | Trade US stocks in an Alpaca paper account with $100,000; no real money | `lib/env.ts`, `lib/providers/alpaca.ts` |
| R2 | Run unattended on every US trading day, 14 to 18 Dec 2026 | `lib/pipeline/tick.ts`, `.github/workflows/tick.yml` |
| R3 | Every position opened because of a specific news event | `position_lifecycles.news_id` (required), `risk.ts` `news_evidence` |
| R4 | Sold within three trading days | `calendar.ts` `exitDeadline`, `orders.ts` `runExits` |
| R5 | No stock above 10% of the portfolio | `risk.ts` `position_cap` and `excessShares` |
| R6 | Never run out of cash | `risk.ts` `cash_positive`, reserve, cash-only sizing |
| R7 | At least 20 completed trades, never forced | Counted on dashboards and reports; nothing generates trades to reach it |
| R8 | Written, checkable reason with its news for every trade | Trade audit page, daily report |
| R9 | System chooses sources and how far to trust them; learns after closes | `scoring.ts`, `sources` and `source_score_history` |
| R10 | Follow emailed condition changes; other mail may arrive | `pipeline/inbox.ts`, `providers/mail.ts` |
| R11 | Short report before each open, including quiet days | `pipeline/report.ts` |
| R12 | Dashboards: Karthik (all, plus daily cost), each family (own share), Mr Anand (overall) | `app/dashboard`, `app/family`, `app/owner`, `app/system` |
| R13 | Submit live link, GitHub repo, paper key pair, system email address | Operator steps in `operations-runbook.md` |

The brief states a submission deadline of 13 December 2026. This build was made on 14 and 15 December.
