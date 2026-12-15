# Environment variables

Put real values in `.env.local` (local) and in Vercel project settings (deployed). Never commit them.

| Name | Required | Meaning |
|---|---|---|
| `DEMO_MODE` | yes | `true` uses mock providers and a local database. Set `false` for the real paper account |
| `TRADING_ENABLED` | yes | `true` allows orders (the pilot must also be armed) |
| `DATABASE_URL` | when not demo | Neon pooled connection string |
| `ALPACA_API_KEY_ID`, `ALPACA_API_SECRET_KEY` | when not demo | **Paper** keys only |
| `ALPACA_TRADING_BASE_URL`, `ALPACA_DATA_BASE_URL` | no | Fixed values; anything else stops the app |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | when not demo | `npm run preflight` lists the models. A comma-separated list is tried in order when a model is busy or over quota |
| `GMAIL_ADDRESS`, `GMAIL_APP_PASSWORD` | when not demo | Preferably the system's own mailbox. Only messages from `AUTHORIZED_RULE_CHANGE_FROM` are downloaded; a Google Workspace address also works |
| `SEC_CONTACT_EMAIL` | when not demo | Sent to the SEC in the User-Agent |
| `CRON_SHARED_SECRET` | deployed | 32+ random characters; also a GitHub secret |
| `APP_URL` | scheduler | Deployed address, as a GitHub secret |
| `PILOT_START_DATE`, `PILOT_END_DATE` | no | Default 2026-12-14 to 2026-12-18 |
| `DISPLAY_TIMEZONE` | no | Default Asia/Kolkata |
| `REPORT_TO`, `AUTHORIZED_RULE_CHANGE_FROM` | no | Default `squad_1@pg27.mesaschool.co` |

The market timezone is fixed to America/New_York in code, so the prompt's `MARKET_TIMEZONE`, `RESEND_*`, `INBOUND_EMAIL_*`, `APP_SESSION_SECRET` and `BOOTSTRAP_ADMIN_*` variables are not used. Sessions are random server-side tokens and users are created from the command line.
