# Assumptions and open questions

## Strategy settings (PROPOSED, need your acceptance)

The brief does not give these. Nothing trades until they are accepted (`npm run arm -- --yes`, or the Controls page) and `TRADING_ENABLED=true`. Change them on the Controls page.

| Setting | Proposed | Why |
|---|---|---|
| Size of each position | 5% of equity | Half the committee ceiling, leaves room for price drift |
| Maximum holding | 2 trading days | Stricter than 3; more round trips can finish inside the window |
| Minimum weighted confidence | 0.65 | Filters weak proposals |
| Cash kept back | 10% | Keeps cash clearly positive |
| New positions per day | 10 | Bounds a bad day |
| Oldest quote / widest spread | 120 s / 1% | Refuse stale or thin prices (free IEX feed) |
| Lowest share price | $5 | Avoid penny stocks |
| Oldest news | 24 h | Act only on current events |
| Deadline exit starts | 150 min before the close | Room for late scheduled runs |
| Model calls per day | 100 | Stay within a free quota |

No stop-loss or take-profit rule has been added: the brief does not ask for one.

## Interpretations

| Assumption | Impact | How to change |
|---|---|---|
| The entry session is day 1 of the holding period | Stricter than the alternative | Holding sessions setting (1 to 3) |
| Nothing is held past 18 December | Last-day entries have little room | `PILOT_END_DATE` |
| "Trade" means a completed round trip; orders and fills are shown separately | Affects progress toward 20 | Reporting only |
| Long positions only; no shorts, options or crypto | Negative news only closes holdings | Not configurable |
| Entries are limit orders, exits are market orders | Entry cost is bounded; exits favour completion | Code |
| Deadline exits and kill-switch "stop new buying" still allow sells | Reduces risk | Use "stop all orders" to block sells too |
| An authorised email may loosen a setting within committee limits | Follows the brief's "follow it from then on" | Code |
| Rules that are not numbers or symbols are stored as restrictions the model must respect | Model judgement applies to these, but they can only block trades | Controls page shows them |
| Official releases without a ticker (Fed, SEC, BEA) are collected but not traded | No macro trades | Code |
| Company announcements come from SEC 8-K filings and their exhibits, not from separate investor-relations pages | Some releases are missed | Add allow-listed feeds in `providers/sources.ts` |

## Needed from you

1. Alpaca **paper** key pair, Gemini key, mailbox and app password, Neon database (see `environment-variables.md`).
2. The 14 approved family shares (`families.csv`: `family_id,name,share_pct`, total 100) and each contact's email. Family views stay disabled until then.
3. Who signs in as Karthik and as Mr Anand, and how assessors get a login.
4. Whether a submission extension exists (the stated deadline has passed).
5. An official Anchorline website, if one exists. The brief contains no link to one.
