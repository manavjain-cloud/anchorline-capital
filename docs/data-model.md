# Data model

Defined in `db/migrations/001_init.sql`. Times are stored in UTC and shown in `DISPLAY_TIMEZONE`.

| Area | Tables |
|---|---|
| Access | `users`, `sessions`, `login_attempts`, `families`, `family_allocations` |
| Rules | `config_versions` (append-only), `system_state` (kill switch, armed, heartbeat) |
| Scheduling | `market_sessions`, `job_leases`, `job_runs` |
| Evidence | `sources`, `source_score_history`, `news_items`, `research_packets`, `ai_analyses` |
| Trading | `trade_signals`, `risk_checks`, `position_lifecycles`, `orders`, `fills`, `portfolio_snapshots` |
| Email | `inbound_emails`, `email_instruction_attempts`, `outbound_reports` |
| Cost and audit | `model_usage`, `system_cost_events`, `audit_events` (append-only) |

Database-level guards: one active position per symbol, one entry per news event and symbol, unique news URL and content hash, unique report key, and triggers that block changes to audit and configuration history.

A role with full database ownership could still remove those triggers. For stronger separation, give the app a role without DDL rights.

`job_tasks` and `pilot_sessions` from the prompt are not separate tables: work is queued by row status, and pilot dates are configuration plus `market_sessions`.
