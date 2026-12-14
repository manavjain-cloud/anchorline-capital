create table users (
  id serial primary key,
  email text not null unique,
  password_hash text not null,
  role text not null check (role in ('karthik','owner','family')),
  family_id int,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table sessions (
  token_hash text primary key,
  user_id int not null references users(id),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create table login_attempts (id serial primary key, key text not null, at timestamptz not null);
create table families (id int primary key, name text not null);
create table family_allocations (
  family_id int primary key references families(id),
  share_pct numeric(9,6) not null check (share_pct > 0 and share_pct <= 100),
  loaded_at timestamptz not null default now()
);
create table config_versions (
  id serial primary key,
  settings jsonb not null,
  changed_by text not null,
  email_id text,
  reason text not null,
  previous jsonb,
  effective_at timestamptz not null
);
create table system_state (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
create table market_sessions (date date primary key, open_at timestamptz not null, close_at timestamptz not null, fetched_at timestamptz not null);
create table job_leases (name text primary key, holder text not null, expires_at timestamptz not null);
create table job_runs (
  id text primary key,
  job text not null,
  started_at timestamptz not null,
  finished_at timestamptz,
  status text not null,
  detail jsonb,
  error text
);
create index job_runs_job_idx on job_runs (job, started_at desc);
create table sources (
  id text primary key,
  type text not null,
  name text not null,
  url text not null,
  enabled boolean not null default true,
  cadence_minutes int not null,
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  score numeric not null default 0.5,
  observations int not null default 0
);
create table source_score_history (
  id serial primary key,
  source_id text not null references sources(id),
  lifecycle_id text not null,
  outcome text not null,
  score_before numeric not null,
  score_after numeric not null,
  observations int not null,
  formula_version text not null,
  detail jsonb not null,
  at timestamptz not null,
  unique (source_id, lifecycle_id)
);
create table news_items (
  id text primary key,
  source_id text not null references sources(id),
  external_id text not null,
  url text not null,
  title text not null,
  body text not null,
  publisher text not null,
  ticker text,
  issuer text,
  published_at timestamptz,
  retrieved_at timestamptz not null,
  content_hash text not null,
  status text not null check (status in ('validated','rejected','analysed','linked','deferred')),
  reason text,
  unique (source_id, external_id)
);
create unique index news_hash_idx on news_items (content_hash);
create unique index news_url_idx on news_items (url);
create index news_status_idx on news_items (status, published_at desc);
create index news_ticker_idx on news_items (ticker);
create table research_packets (id text primary key, news_id text not null references news_items(id), packet jsonb not null, created_at timestamptz not null);
create table ai_analyses (
  id text primary key,
  packet_id text not null references research_packets(id),
  model text not null,
  prompt_version text not null,
  schema_version text not null,
  request_id text,
  valid boolean not null,
  error text,
  output jsonb,
  input_tokens int,
  output_tokens int,
  duration_ms int,
  created_at timestamptz not null
);
create table trade_signals (
  id text primary key,
  news_id text not null references news_items(id),
  analysis_id text not null references ai_analyses(id),
  ticker text,
  action text not null,
  confidence numeric,
  rationale text not null,
  status text not null check (status in ('pending','executed','rejected','no_trade','expired')),
  decision_reason text,
  created_at timestamptz not null,
  expires_at timestamptz not null
);
create index signals_status_idx on trade_signals (status, created_at desc);
create table risk_checks (
  id serial primary key,
  signal_id text,
  lifecycle_id text,
  ticker text not null,
  side text not null,
  approved boolean not null,
  checks jsonb not null,
  config_version int not null,
  at timestamptz not null
);
create table position_lifecycles (
  id text primary key,
  ticker text not null,
  signal_id text not null references trade_signals(id),
  news_id text not null references news_items(id),
  status text not null check (status in ('pending_open','open','closing','closed','cancelled')),
  bought_qty numeric not null default 0,
  buy_value numeric not null default 0,
  sold_qty numeric not null default 0,
  sell_value numeric not null default 0,
  entry_session date not null,
  exit_deadline_session date not null,
  exit_deadline_at timestamptz not null,
  exit_reason text,
  opened_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null
);
create unique index one_active_lifecycle on position_lifecycles (ticker) where status in ('pending_open','open','closing');
create unique index one_entry_per_event on position_lifecycles (news_id, ticker) where status <> 'cancelled';
create table orders (
  client_order_id text primary key,
  lifecycle_id text not null references position_lifecycles(id),
  broker_order_id text,
  ticker text not null,
  side text not null check (side in ('buy','sell')),
  type text not null,
  qty numeric not null,
  limit_price numeric,
  status text not null,
  filled_qty numeric not null default 0,
  filled_avg_price numeric,
  reason text not null,
  error text,
  created_at timestamptz not null,
  updated_at timestamptz not null
);
create index orders_open_idx on orders (status);
create table fills (
  id serial primary key,
  client_order_id text not null references orders(client_order_id),
  qty numeric not null,
  price numeric not null,
  cumulative_qty numeric not null,
  at timestamptz not null,
  unique (client_order_id, cumulative_qty)
);
create table portfolio_snapshots (
  id serial primary key,
  at timestamptz not null,
  equity numeric not null,
  cash numeric not null,
  buying_power numeric not null,
  last_equity numeric,
  positions jsonb not null
);
create index snapshots_at_idx on portfolio_snapshots (at desc);
create table inbound_emails (
  message_id text primary key,
  from_address text not null,
  subject text not null,
  received_at timestamptz not null,
  authenticated boolean not null,
  status text not null,
  reason text not null
);
create table email_instruction_attempts (
  id serial primary key,
  message_id text not null references inbound_emails(message_id),
  parsed jsonb,
  accepted boolean not null,
  reason text not null,
  config_version int,
  at timestamptz not null
);
create table outbound_reports (
  idempotency_key text primary key,
  session_date date not null,
  recipient text not null,
  subject text not null,
  text_body text not null,
  html_body text not null,
  status text not null,
  provider_message_id text,
  error text,
  attempts int not null default 0,
  sent_at timestamptz,
  created_at timestamptz not null
);
create table model_usage (
  id serial primary key,
  at timestamptz not null,
  model text not null,
  purpose text not null,
  input_tokens int,
  output_tokens int,
  ok boolean not null,
  http_status int
);
create table system_cost_events (
  id serial primary key,
  at timestamptz not null,
  provider text not null,
  basis text not null check (basis in ('actual','estimated','unknown')),
  amount_usd numeric,
  note text not null
);
create table audit_events (
  id bigserial primary key,
  at timestamptz not null,
  actor text not null,
  action text not null,
  subject text,
  detail jsonb
);
create index audit_at_idx on audit_events (at desc);

create function forbid_mutation() returns trigger language plpgsql as $f$
begin raise exception 'audit records are append-only'; end $f$;
create trigger audit_append_only before update or delete on audit_events for each row execute function forbid_mutation();
create trigger config_append_only before update or delete on config_versions for each row execute function forbid_mutation();
