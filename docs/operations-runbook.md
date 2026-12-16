# Operations runbook

## Go live

1. Create the accounts: Alpaca **paper** keys, Gemini API key, a new Gmail mailbox (turn on 2-step verification, create an app password), a Neon project (copy the pooled connection string).
2. Fill `.env.local`. Set `DEMO_MODE=false`; keep `TRADING_ENABLED=false`.
3. `npm run db:migrate`
4. `npm run preflight` until every line is `[ok]`. Set `GEMINI_MODEL` from the printed list. Alpaca must print `paper=true` and equity 100000.
5. Create users: `npm run user:create -- --email=... --role=karthik` (then `owner`, and `family --family=N`).
6. When the shares are approved: `npm run families:load -- families.csv`.
7. Push to GitHub. Import the repo in Vercel and add the same variables. Never add them to the repo.
8. Add GitHub Actions secrets `APP_URL` and `CRON_SHARED_SECRET`. Run the `pilot-tick` workflow by hand once and read its log.
9. Send one test rule change from the authorised address and confirm it on the Controls page.
10. Review the strategy settings, run `npm run arm -- --yes`, then set `TRADING_ENABLED=true` in Vercel and redeploy.

If deployment is not ready for a session, `npm run tick` runs one pass from this computer against the same database. Repeat it every 5 minutes while the computer stays on.

## Stop

Controls page: "Stop new buying" (sells still happen) or "Stop all orders". `npm run disarm` also prevents new positions.

## Daily checks

- Health page: last run `ok`, no gaps.
- Operations page: no reconciliation or starting-balance warning.
- The report arrived before 8:00 PM IST.

## When something is wrong

| Symptom | Action |
|---|---|
| "Broker and ledger disagree" | Compare Alpaca positions with the Trades page. A manual trade in the account causes this. New buying stays blocked until they match |
| "exit deadline passed" | Check the order on the Trades page; the system retries each tick. If it cannot, close it in the Alpaca paper dashboard and record why |
| Order `unknown` | Leave it; it is reconciled from the broker on the next tick |
| Quota errors from Gemini | Items stay queued. Lower calls per day or pick another free model |
| Email rejected | The reason is on the Controls page. Ask the sender to resend; the previous rules stay in force |
| Rule-change email cannot be read | New buying is held until a later tick processes it |
| Runs missing | Start `pilot-tick` manually; it cannot duplicate orders |

Do not reset the paper account without the owner's agreement.

## How the scheduler runs (from 16 December 2026)

GitHub dropped most timed runs on 15 December, so `pilot-tick` no longer depends on its timer. One run calls `/api/tick` every 5 minutes for about 5.5 hours and then starts the next run itself. An hourly timer restarts the chain if it breaks. It stops by itself at 03:00 UTC on 19 December 2026.

- **Check it:** the Actions tab should always show one `pilot-tick` run in progress.
- **Start it:** Actions, `pilot-tick`, Run workflow.
- **Stop it:** Actions, `pilot-tick`, the "..." menu, Disable workflow, and then cancel the run in progress. Cancelling alone is not enough, because the hourly timer would restart it.
- **Note:** stopping the scheduler also stops deadline sells. To stop buying only, use `npm run disarm`.

