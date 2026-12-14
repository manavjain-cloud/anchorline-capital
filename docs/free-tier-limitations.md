# Free-tier limitations

Checked 15 December 2026 by web search of provider pages. Confirm on each provider's own page before relying on a number.

| Service | What was found | Consequence here |
|---|---|---|
| GitHub Actions | Free plan: 2,000 private-repo minutes a month. Scheduled runs can be delayed, or dropped under load | About 380 minutes per pilot day, roughly 1,500 for 15 to 18 Dec. **Exact timing cannot be promised.** Overlapping starts, a 150-minute exit lead and gap detection reduce, not remove, the risk |
| Vercel Hobby | Non-commercial personal use only; functions up to 300 s; its cron is not suitable for market polling | Acceptable for a class exercise, not for a commercial service. Vercel cron is not used |
| Neon Free | 100 CU-hours and 1 GB per project | Ample for one week. Frequent ticks keep compute awake during the day |
| Gemini free tier | Per-project limits that vary by model; check AI Studio. Submitted content may be used to improve Google products | Only public filings and rule-change email text are sent; no family data. Daily call cap; on a quota error items stay queued and there is no paid fallback |
| Resend | Without a verified domain it can only send to the account owner | Not used. A dedicated Gmail mailbox sends and reads instead |
| Gmail | Daily sending limits, far above one report a day | Needs 2-step verification and an app password |
| Alpaca paper | Free market data is the IEX feed only | Thin names may show wide or empty quotes and are refused |
| SEC EDGAR | 10 requests a second; a contact email in the User-Agent | Requests are spaced; `SEC_CONTACT_EMAIL` is required |

Sources: [Vercel Hobby](https://vercel.com/docs/plans/hobby), [Vercel cron pricing](https://vercel.com/docs/cron-jobs/usage-and-pricing), [GitHub billing](https://docs.github.com/en/billing/managing-billing-for-github-actions/about-billing-for-github-actions), [Neon free plan](https://neon.com/faqs/free-plan-limits-and-quotas), [Gemini rate limits](https://ai.google.dev/gemini-api/docs/rate-limits), [Resend resend.dev limits](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain).
